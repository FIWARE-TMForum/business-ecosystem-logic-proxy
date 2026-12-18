/* Copyright (c) 2015 CoNWeT Lab., Universidad Politécnica de Madrid
 * Copyright (c) 2026 Future Internet Consulting and Development Solutions S.L.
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

const proxyquire = require('proxyquire');

const testUtils = require('../../utils');

describe('Charging API', function() {
    const PRIVATE_ERROR = {
        status: 403,
        message: 'This API is private'
    };

    const getChargingAPI = function() {
        return proxyquire('../../../controllers/tmf-apis/charging', {
            './../../lib/logger': testUtils.emptyLogger
        }).charging;
    };

    it('should call callback without errors when URL is allowed', function(done) {
        const chargingApi = getChargingAPI();

        const req = {
            method: 'GET',
            apiUrl: 'api/orderManagement/orders/accept'
        };

        chargingApi.checkPermissions(req, (err) => {
            expect(err).toBe(null);
            done();
        });
    });

    it('should call callback with errors when URL is not allowed', function(done) {
        const chargingApi = getChargingAPI();

        const req = {
            method: 'GET',
            apiUrl: 'api/orderManagement/orders/refund'
        };

        chargingApi.checkPermissions(req, (err) => {
            expect(err).toEqual(PRIVATE_ERROR);
            done();
        });
    });

    ['api/orderManagement/notify/configured', 'api/orderManagement/notify/configured/'].forEach((apiUrl) => {
        it(`should allow the contact-us URL ${apiUrl}`, function(done) {
            const chargingApi = getChargingAPI();

            chargingApi.checkPermissions({ method: 'POST', apiUrl: apiUrl }, (err) => {
                expect(err).toBe(null);
                done();
            });
        });
    });

    [
        'api/orderManagement/notify',
        'api/orderManagement/notify/',
        'api/orderManagement/notify?x=1',
        'api/orderManagement/notify/compliance',
        'api/orderManagement/notify/compliance/',
        'api//orderManagement/notify//Compliance?x=1',
        'api//orderManagement//notify',
        'api/ORDERMANAGEMENT/Notify',
        'api/orderManagement/%6Eotify',
        'api/orderManagement/orders//refund'
    ].forEach((apiUrl) => {
        it(`should block the private URL ${apiUrl}`, function(done) {
            const chargingApi = getChargingAPI();

            chargingApi.checkPermissions({ method: 'POST', apiUrl: apiUrl }, (err) => {
                expect(err).toEqual(PRIVATE_ERROR);
                done();
            });
        });
    });
});
