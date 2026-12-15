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

describe('Compliance controller', function() {
    const OWNER_PARTY = 'urn:organization:owner';
    const SPEC_URL = 'http://catalog.example.com:8080/catalog/productSpecification/prod-1';

    const storedSpec = {
        id: 'prod-1',
        name: 'Stored spec',
        version: '1.0',
        relatedParty: [{ id: OWNER_PARTY, role: 'Seller' }]
    };

    const getController = function(opts) {
        opts = opts || {};

        const axios = opts.axios || {
            request: jasmine.createSpy('request').and.returnValue(Promise.resolve({ data: storedSpec }))
        };

        const cache = opts.cache || {
            lock: jasmine.createSpy('lock').and.returnValue(Promise.resolve()),
            release: jasmine.createSpy('release').and.returnValue(Promise.resolve(true)),
            getByOwner: jasmine.createSpy('getByOwner').and.returnValue(Promise.resolve(null))
        };

        const requestCert = opts.requestCert || jasmine.createSpy('requestProductOfferingCertificate')
            .and.returnValue(Promise.resolve({ status: 201, body: { certificateId: 'cert-1' } }));

        const tmfUtils = {
            isOwner: jasmine.createSpy('isOwner').and.callFake(function(req, spec) {
                return spec.relatedParty.some((p) => p.id === req.user.partyId && p.role === 'Seller');
            })
        };

        const utils = {
            getAPIProtocol: () => 'http',
            getAPIHost: () => 'catalog.example.com',
            getAPIPort: () => 8080,
            getAPIPath: () => '/catalog',
            isAdmin: (user) => user.roles.some((r) => r.name === 'admin'),
            isOrganization: (req) => !!req.user && !!req.user.userId
        };

        const storeClient = opts.storeClient || {
            notifyOrganization: jasmine.createSpy('notifyOrganization').and.callFake(
                (recipient, subject, message, callback) => callback(null, { status: 200 })
            )
        };

        const controller = proxyquire('../../controllers/compliance', {
            axios: axios,
            './../lib/compliance': {
                complianceClient: {
                    requestProductOfferingCertificate: requestCert
                }
            },
            './../lib/complianceValidationCache': {
                complianceValidationCache: cache
            },
            './../lib/store': {
                storeClient: storeClient
            },
            './../lib/tmfUtils': tmfUtils,
            './../lib/utils': utils,
            './../lib/logger': {
                logger: {
                    getLogger: function() {
                        return {
                            info: function() {},
                            debug: function() {},
                            warn: function() {},
                            error: function() {}
                        };
                    }
                }
            }
        }).compliance;

        return { controller, axios, cache, requestCert, tmfUtils, storeClient };
    };

    const getResponse = function() {
        const res = {
            status: jasmine.createSpy('status'),
            json: jasmine.createSpy('json'),
            end: jasmine.createSpy('end')
        };

        res.status.and.callFake(function() {
            return res;
        });

        return res;
    };

    const ownerUser = function() {
        // Organization profile, as built by the auth middleware when acting on behalf of it
        return { id: 'org-1', userId: 'user-1', partyId: OWNER_PARTY, accessToken: 'test-token', roles: [] };
    };

    const flushPromises = function() {
        return new Promise((resolve) => setImmediate(resolve));
    };

    describe('requestCertificate', function() {
        it('should return 401 when credentials are missing', async function() {
            const { controller } = getController();
            const res = getResponse();

            await controller.requestCertificate({ body: '{}' }, res);

            expect(res.status).toHaveBeenCalledWith(401);
            expect(res.json).toHaveBeenCalledWith({ error: 'Missing credentials' });
        });

        it('should return 403 when the requester is an individual', async function() {
            const { controller, axios, cache, storeClient } = getController();
            const res = getResponse();

            await controller.requestCertificate(
                { user: { partyId: 'urn:individual:1', accessToken: 'test-token', roles: [] }, body: '{"id":"prod-1"}' },
                res
            );

            expect(res.status).toHaveBeenCalledWith(403);
            expect(res.json).toHaveBeenCalledWith({
                error: 'Compliance validations can only be requested on behalf of an organization'
            });
            expect(axios.request).not.toHaveBeenCalled();
            expect(cache.lock).not.toHaveBeenCalled();
            expect(storeClient.notifyOrganization).not.toHaveBeenCalled();
        });

        it('should return 400 when body is invalid', async function() {
            const { controller, axios } = getController();
            const res = getResponse();

            await controller.requestCertificate({ user: ownerUser(), body: '{"invalid-json"' }, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: 'Invalid body' });
            expect(axios.request).not.toHaveBeenCalled();
        });

        it('should return 400 when the product specification id is missing', async function() {
            const { controller, axios } = getController();
            const res = getResponse();

            await controller.requestCertificate({ user: ownerUser(), body: '{"name":"spec"}' }, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: 'Invalid body' });
            expect(axios.request).not.toHaveBeenCalled();
        });

        it('should return 404 when the product specification does not exist', async function() {
            const axios = {
                request: jasmine.createSpy('request').and.returnValue(Promise.reject({ response: { status: 404, data: {} } }))
            };
            const { controller, cache, requestCert } = getController({ axios });
            const res = getResponse();

            await controller.requestCertificate({ user: ownerUser(), body: '{"id":"prod-1"}' }, res);

            expect(res.status).toHaveBeenCalledWith(404);
            expect(res.json).toHaveBeenCalledWith({ error: 'Product specification not found' });
            expect(cache.lock).not.toHaveBeenCalled();
            expect(requestCert).not.toHaveBeenCalled();
        });

        it('should return 504 when the catalog API is unreachable', async function() {
            const axios = {
                request: jasmine.createSpy('request').and.returnValue(Promise.reject(new Error('ECONNREFUSED')))
            };
            const { controller, cache } = getController({ axios });
            const res = getResponse();

            await controller.requestCertificate({ user: ownerUser(), body: '{"id":"prod-1"}' }, res);

            expect(res.status).toHaveBeenCalledWith(504);
            expect(res.json).toHaveBeenCalledWith({ error: 'Catalog API unreachable' });
            expect(cache.lock).not.toHaveBeenCalled();
        });

        it('should return 403 when the user is not the owner of the product specification', async function() {
            const { controller, cache, requestCert } = getController();
            const res = getResponse();
            const user = ownerUser();
            user.partyId = 'urn:organization:other';

            await controller.requestCertificate({ user: user, body: '{"id":"prod-1"}' }, res);

            expect(res.status).toHaveBeenCalledWith(403);
            expect(res.json).toHaveBeenCalledWith({
                error: 'You are not authorized to request the validation of this product specification'
            });
            expect(cache.lock).not.toHaveBeenCalled();
            expect(requestCert).not.toHaveBeenCalled();
        });

        it('should return 409 when a validation is already in progress', async function() {
            const cache = {
                lock: jasmine.createSpy('lock').and.returnValue(Promise.reject({
                    status: 409,
                    message: 'Product specification validation already in progress'
                })),
                release: jasmine.createSpy('release'),
                getByOwner: jasmine.createSpy('getByOwner')
            };
            const { controller, requestCert } = getController({ cache });
            const res = getResponse();

            await controller.requestCertificate({ user: ownerUser(), body: '{"id":"prod-1"}' }, res);

            expect(res.status).toHaveBeenCalledWith(409);
            expect(res.json).toHaveBeenCalledWith({ error: 'Product specification validation already in progress' });
            expect(requestCert).not.toHaveBeenCalled();
            expect(cache.release).not.toHaveBeenCalled();
        });

        it('should return 500 when the validation entry cannot be saved', async function() {
            const cache = {
                lock: jasmine.createSpy('lock').and.returnValue(Promise.reject(new Error('Mongo down'))),
                release: jasmine.createSpy('release'),
                getByOwner: jasmine.createSpy('getByOwner')
            };
            const { controller, requestCert } = getController({ cache });
            const res = getResponse();

            await controller.requestCertificate({ user: ownerUser(), body: '{"id":"prod-1"}' }, res);

            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.json).toHaveBeenCalledWith({ error: 'Error registering the compliance validation request' });
            expect(requestCert).not.toHaveBeenCalled();
        });

        it('should lock the spec and request the certificate using the stored product specification', async function() {
            const { controller, axios, cache, requestCert } = getController();
            const res = getResponse();

            // Body content other than the id must be ignored
            const body = {
                id: 'prod-1',
                name: 'Tampered name',
                relatedParty: [{ id: 'urn:organization:someone-else', role: 'Seller' }]
            };

            await controller.requestCertificate({ user: ownerUser(), body: JSON.stringify(body) }, res);

            expect(axios.request).toHaveBeenCalledWith({ url: SPEC_URL, method: 'GET' });
            expect(cache.lock).toHaveBeenCalledWith('prod-1', OWNER_PARTY);
            expect(requestCert).toHaveBeenCalledWith(storedSpec, 'test-token');
            expect(cache.release).not.toHaveBeenCalled();
            expect(res.status).toHaveBeenCalledWith(201);
            expect(res.json).toHaveBeenCalledWith({ certificateId: 'cert-1' });
        });

        it('should notify the provider organization when the validation is requested', async function() {
            const { controller, storeClient } = getController();
            const res = getResponse();

            await controller.requestCertificate({ user: ownerUser(), body: '{"id":"prod-1"}' }, res);

            expect(storeClient.notifyOrganization).toHaveBeenCalledWith(
                OWNER_PARTY,
                'Compliance profile validation requested',
                jasmine.any(String),
                jasmine.any(Function)
            );

            const message = storeClient.notifyOrganization.calls.mostRecent().args[2];
            expect(message).toContain('Stored spec');
            expect(message).toContain('1.0');
            expect(message).toContain('prod-1');
        });

        it('should escape the product information included in the notification', async function() {
            const spec = Object.assign({}, storedSpec, { name: 'My <b>product</b> & "co"' });
            const axios = {
                request: jasmine.createSpy('request').and.returnValue(Promise.resolve({ data: spec }))
            };
            const { controller, storeClient } = getController({ axios });
            const res = getResponse();

            await controller.requestCertificate({ user: ownerUser(), body: '{"id":"prod-1"}' }, res);

            const message = storeClient.notifyOrganization.calls.mostRecent().args[2];
            expect(message).toContain('My &lt;b&gt;product&lt;/b&gt; &amp; &quot;co&quot;');
            expect(message).not.toContain('<b>product</b>');
        });

        it('should not wait for the notification to answer the provider', async function() {
            const storeClient = {
                // The callback is never called
                notifyOrganization: jasmine.createSpy('notifyOrganization')
            };
            const { controller } = getController({ storeClient });
            const res = getResponse();

            await controller.requestCertificate({ user: ownerUser(), body: '{"id":"prod-1"}' }, res);

            expect(res.status).toHaveBeenCalledWith(201);
            expect(res.json).toHaveBeenCalledWith({ certificateId: 'cert-1' });
        });

        it('should return the validation response if the notification fails', async function() {
            const storeClient = {
                notifyOrganization: jasmine.createSpy('notifyOrganization').and.callFake(
                    (recipient, subject, message, callback) => callback({ status: 400, message: 'No email' })
                )
            };
            const { controller, cache } = getController({ storeClient });
            const res = getResponse();

            await controller.requestCertificate({ user: ownerUser(), body: '{"id":"prod-1"}' }, res);
            await flushPromises();

            expect(storeClient.notifyOrganization).toHaveBeenCalled();
            expect(cache.release).not.toHaveBeenCalled();
            expect(res.status.calls.count()).toBe(1);
            expect(res.status).toHaveBeenCalledWith(201);
            expect(res.json).toHaveBeenCalledWith({ certificateId: 'cert-1' });
        });

        it('should return the validation response if the notification throws synchronously', async function() {
            const storeClient = {
                notifyOrganization: jasmine.createSpy('notifyOrganization').and.throwError('boom')
            };
            const { controller } = getController({ storeClient });
            const res = getResponse();

            await controller.requestCertificate({ user: ownerUser(), body: '{"id":"prod-1"}' }, res);
            await flushPromises();

            expect(res.status.calls.count()).toBe(1);
            expect(res.status).toHaveBeenCalledWith(201);
        });

        it('should release the lock and map service errors to API response', async function() {
            const requestCert = jasmine.createSpy('requestProductOfferingCertificate').and.returnValue(Promise.reject({
                status: 422,
                body: { error: 'Invalid compliance request' },
                message: 'Invalid compliance request'
            }));
            const { controller, cache, storeClient } = getController({ requestCert });
            const res = getResponse();

            await controller.requestCertificate({ user: ownerUser(), body: '{"id":"prod-1"}' }, res);

            expect(cache.release).toHaveBeenCalledWith('prod-1');
            expect(storeClient.notifyOrganization).not.toHaveBeenCalled();
            expect(res.status).toHaveBeenCalledWith(422);
            expect(res.json).toHaveBeenCalledWith({ error: 'Invalid compliance request' });
        });

        it('should return the service error even if the lock cannot be released', async function() {
            const requestCert = jasmine.createSpy('requestProductOfferingCertificate').and.returnValue(Promise.reject({
                status: 504,
                message: 'Compliance server unreachable'
            }));
            const cache = {
                lock: jasmine.createSpy('lock').and.returnValue(Promise.resolve()),
                release: jasmine.createSpy('release').and.returnValue(Promise.reject(new Error('Mongo down'))),
                getByOwner: jasmine.createSpy('getByOwner')
            };
            const { controller } = getController({ requestCert, cache });
            const res = getResponse();

            await controller.requestCertificate({ user: ownerUser(), body: '{"id":"prod-1"}' }, res);

            expect(cache.release).toHaveBeenCalledWith('prod-1');
            expect(res.status).toHaveBeenCalledWith(504);
            expect(res.json).toHaveBeenCalledWith({ error: 'Compliance server unreachable' });
        });
    });

    describe('getValidationStatus', function() {
        it('should return 401 when credentials are missing', async function() {
            const { controller } = getController();
            const res = getResponse();

            await controller.getValidationStatus({ params: { specId: 'prod-1' } }, res);

            expect(res.status).toHaveBeenCalledWith(401);
        });

        it('should return inProgress false when there is no entry for the caller', async function() {
            const { controller, cache, axios } = getController();
            const res = getResponse();

            await controller.getValidationStatus({ user: ownerUser(), params: { specId: 'prod-1' } }, res);

            expect(cache.getByOwner).toHaveBeenCalledWith('prod-1', OWNER_PARTY);
            expect(axios.request).not.toHaveBeenCalled();
            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.json).toHaveBeenCalledWith({ specId: 'prod-1', inProgress: false });
        });

        it('should return inProgress true with the request date when there is an entry', async function() {
            const requestedAt = new Date('2026-12-01T10:00:00Z');
            const cache = {
                lock: jasmine.createSpy('lock'),
                release: jasmine.createSpy('release'),
                getByOwner: jasmine.createSpy('getByOwner').and.returnValue(Promise.resolve({
                    specId: 'prod-1',
                    partyId: OWNER_PARTY,
                    requestedAt: requestedAt
                }))
            };
            const { controller } = getController({ cache });
            const res = getResponse();

            await controller.getValidationStatus({ user: ownerUser(), params: { specId: 'prod-1' } }, res);

            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.json).toHaveBeenCalledWith({ specId: 'prod-1', inProgress: true, requestedAt: requestedAt });
        });

        it('should return 500 when the cache cannot be queried', async function() {
            const cache = {
                lock: jasmine.createSpy('lock'),
                release: jasmine.createSpy('release'),
                getByOwner: jasmine.createSpy('getByOwner').and.returnValue(Promise.reject(new Error('Mongo down')))
            };
            const { controller } = getController({ cache });
            const res = getResponse();

            await controller.getValidationStatus({ user: ownerUser(), params: { specId: 'prod-1' } }, res);

            expect(res.status).toHaveBeenCalledWith(500);
        });
    });

    describe('cancelValidation', function() {
        const adminUser = function() {
            return { id: 'admin', partyId: 'urn:individual:admin', roles: [{ name: 'admin' }] };
        };

        it('should return 401 when credentials are missing', async function() {
            const { controller } = getController();
            const res = getResponse();

            await controller.cancelValidation({ params: { specId: 'prod-1' } }, res);

            expect(res.status).toHaveBeenCalledWith(401);
        });

        it('should return 403 when the user is not an admin', async function() {
            const { controller, cache } = getController();
            const res = getResponse();

            await controller.cancelValidation({ user: ownerUser(), params: { specId: 'prod-1' } }, res);

            expect(res.status).toHaveBeenCalledWith(403);
            expect(cache.release).not.toHaveBeenCalled();
        });

        it('should remove the entry and return 204', async function() {
            const { controller, cache } = getController();
            const res = getResponse();

            await controller.cancelValidation({ user: adminUser(), params: { specId: 'prod-1' } }, res);

            expect(cache.release).toHaveBeenCalledWith('prod-1');
            expect(res.status).toHaveBeenCalledWith(204);
            expect(res.end).toHaveBeenCalled();
        });

        it('should return 404 when there is no entry', async function() {
            const cache = {
                lock: jasmine.createSpy('lock'),
                release: jasmine.createSpy('release').and.returnValue(Promise.resolve(false)),
                getByOwner: jasmine.createSpy('getByOwner')
            };
            const { controller } = getController({ cache });
            const res = getResponse();

            await controller.cancelValidation({ user: adminUser(), params: { specId: 'prod-1' } }, res);

            expect(res.status).toHaveBeenCalledWith(404);
        });

        it('should return 500 when the entry cannot be removed', async function() {
            const cache = {
                lock: jasmine.createSpy('lock'),
                release: jasmine.createSpy('release').and.returnValue(Promise.reject(new Error('Mongo down'))),
                getByOwner: jasmine.createSpy('getByOwner')
            };
            const { controller } = getController({ cache });
            const res = getResponse();

            await controller.cancelValidation({ user: adminUser(), params: { specId: 'prod-1' } }, res);

            expect(res.status).toHaveBeenCalledWith(500);
        });
    });
});
