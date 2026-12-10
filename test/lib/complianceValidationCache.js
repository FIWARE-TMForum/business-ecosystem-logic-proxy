/* Copyright (c) 2026 Future Internet Consulting and Development Solutions S.L.
 *
 * This file belongs to the business-ecosystem-logic-proxy of the
 * Business API Ecosystem
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as
 * published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

const proxyquire = require('proxyquire').noCallThru();

describe('Compliance validation cache', function() {
    let model;
    let cache;

    beforeEach(function() {
        model = jasmine.createSpyObj('ComplianceValidation', ['create', 'deleteOne', 'findOne']);
        cache = proxyquire('../../lib/complianceValidationCache', {
            '../db/schemas/complianceValidation': model
        }).complianceValidationCache;
    });

    describe('lock', function() {
        it('should create an entry with the spec and party', async function() {
            model.create.and.returnValue(Promise.resolve({}));

            await cache.lock('prod-1', 'party-1');

            expect(model.create).toHaveBeenCalledTimes(1);
            const doc = model.create.calls.argsFor(0)[0];
            expect(doc.specId).toEqual('prod-1');
            expect(doc.partyId).toEqual('party-1');
            expect(doc.requestedAt instanceof Date).toBe(true);
        });

        it('should throw a 409 error if the spec is already locked', async function() {
            model.create.and.returnValue(Promise.reject({ code: 11000 }));

            let error;
            try {
                await cache.lock('prod-1', 'party-1');
            } catch (err) {
                error = err;
            }

            expect(error).toEqual({
                status: 409,
                message: 'Product specification validation already in progress'
            });
        });

        it('should propagate other database errors', async function() {
            const dbError = new Error('Mongo down');
            model.create.and.returnValue(Promise.reject(dbError));

            let error;
            try {
                await cache.lock('prod-1', 'party-1');
            } catch (err) {
                error = err;
            }

            expect(error).toBe(dbError);
        });
    });

    describe('release', function() {
        it('should return true when an entry is removed', async function() {
            model.deleteOne.and.returnValue(Promise.resolve({ deletedCount: 1 }));

            const result = await cache.release('prod-1');

            expect(model.deleteOne).toHaveBeenCalledWith({ specId: 'prod-1' });
            expect(result).toBe(true);
        });

        it('should return false when there is no entry', async function() {
            model.deleteOne.and.returnValue(Promise.resolve({ deletedCount: 0 }));

            const result = await cache.release('prod-1');

            expect(result).toBe(false);
        });
    });

    describe('getByOwner', function() {
        it('should query the entry by spec and party', async function() {
            const entry = { specId: 'prod-1', partyId: 'party-1' };
            const lean = jasmine.createSpy('lean').and.returnValue(Promise.resolve(entry));
            model.findOne.and.returnValue({ lean: lean });

            const result = await cache.getByOwner('prod-1', 'party-1');

            expect(model.findOne).toHaveBeenCalledWith({ specId: 'prod-1', partyId: 'party-1' });
            expect(result).toBe(entry);
        });
    });
});
