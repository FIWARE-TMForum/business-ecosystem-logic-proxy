/* Copyright (c) 2015 - 2018 CoNWeT Lab., Universidad Politécnica de Madrid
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

var proxyquire = require('proxyquire').noCallThru();
const testUtils = require('../../utils');

describe('Usage Management API', function() {
    const config = testUtils.getDefaultConfig();
    const DEFAULT_USER_ID = 'userId';

    const getUsageManagementAPI = function(accountingService, storeClient, utils, tmfUtils, axios) {
        const dependencies = {
            './../../db/schemas/accountingService': accountingService,
            './../../config': config,
            './../../lib/store': storeClient,
            './../../lib/utils': utils,
            './../../lib/tmfUtils': tmfUtils
        };

        if (axios) {
            dependencies.axios = axios;
        }

        return proxyquire('../../../controllers/tmf-apis/usageManagement', dependencies).usageManagement;
    };

    describe('Check Permissions', function() {
        /// ///////////////////////////////////////////////////////////////////////////////////////////
        /// ////////////////////////////////////// NOT ALLOWED ////////////////////////////////////////
        /// ///////////////////////////////////////////////////////////////////////////////////////////

        describe('Not allowed methods', function() {
            const methodNotAllowedStatus = 405;
            const methodNotAllowedMessage = 'This method used is not allowed in the accessed API';

            const testMethodNotAllowed = function(method, done) {
                const utils = jasmine.createSpyObj('utils', ['methodNotAllowed', 'validateLoggedIn']);
                utils.methodNotAllowed.and.callFake(function(req, callback) {
                    return callback({
                        status: methodNotAllowedStatus,
                        message: methodNotAllowedMessage
                    });
                });

                const usageManagementAPI = getUsageManagementAPI({}, {}, utils, {});

                const path = '/apiKeys';

                const req = {
                    method: method,
                    apiUrl: `/${config.endpoints.usage.path}${path}`,
                    url: path
                };

                usageManagementAPI.checkPermissions(req, function(err) {
                    expect(err).not.toBe(null);
                    expect(utils.methodNotAllowed).toHaveBeenCalled();
                    expect(err.status).toBe(methodNotAllowedStatus);
                    expect(err.message).toBe(methodNotAllowedMessage);

                    done();
                });
            };

            it('should reject PUT requests', function(done) {
                testMethodNotAllowed('PUT', done);
            });

            it('should reject DELETE requests', function(done) {
                testMethodNotAllowed('DELETE', done);
            });
        });

        /// ///////////////////////////////////////////////////////////////////////////////////////////
        /// /////////////////////////////////// NOT AUTHENTICATED /////////////////////////////////////
        /// ///////////////////////////////////////////////////////////////////////////////////////////

        describe('Not Authenticated Requests', function() {
            it('should reject not authenticated GET requests', function(done) {
                const requestNotAuthenticatedStatus = 401;
                const requestNotAuthenticatedMessage = 'You need to be authenticated to create/update/delete resources';

                const utils = jasmine.createSpyObj('utils', ['validateLoggedIn']);
                utils.validateLoggedIn.and.callFake(function(req, callback) {
                    return callback({
                        status: requestNotAuthenticatedStatus,
                        message: requestNotAuthenticatedMessage
                    });
                });

                const tmfUtils = jasmine.createSpyObj('tmfUtils', ['filterRelatedPartyFields']);

                const usageManagementAPI = getUsageManagementAPI({}, {}, utils, tmfUtils);
                const path = '/apiKeys';

                const req = {
                    method: 'GET',
                    url: path
                };

                usageManagementAPI.checkPermissions(req, function(err) {
                    expect(err).not.toBe(null);
                    expect(utils.validateLoggedIn).toHaveBeenCalled();
                    expect(tmfUtils.filterRelatedPartyFields).not.toHaveBeenCalled();
                    expect(err.status).toBe(requestNotAuthenticatedStatus);
                    expect(err.message).toBe(requestNotAuthenticatedMessage);

                    done();
                });
            });
        });

        /// ///////////////////////////////////////////////////////////////////////////////////////////
        /// ////////////////////////////////////// RETRIEVAL //////////////////////////////////////////
        /// ///////////////////////////////////////////////////////////////////////////////////////////

        describe('GET', function() {
            const testGetUsage = function(filterRelatedPartyFields, expectedErr, validator, query, done) {
                const utils = jasmine.createSpyObj('utils', ['validateLoggedIn']);
                utils.validateLoggedIn.and.callFake(function(req, callback) {
                    return callback();
                });

                const tmfUtils = jasmine.createSpyObj('tmfUtils', ['filterRelatedPartyFields']);
                tmfUtils.filterRelatedPartyFields.and.callFake(filterRelatedPartyFields);

                const storeClient = jasmine.createSpyObj('storeClient', ['refreshUsage']);
                storeClient.refreshUsage.and.callFake((o, p, cb) => {
                    cb(null);
                });

                const req = {
                    method: 'GET',
                    user: {partyId:DEFAULT_USER_ID},
                    query: query
                };

                const usageManagementAPI = getUsageManagementAPI({}, { storeClient: storeClient }, utils, tmfUtils);

                usageManagementAPI.checkPermissions(req, function(err) {
                    expect(err).toEqual(expectedErr);
                    expect(utils.validateLoggedIn).toHaveBeenCalled();
                    expect(tmfUtils.filterRelatedPartyFields).toHaveBeenCalled();

                    validator(storeClient);
                    done();
                });
            };

            it('should call callback without errors when user is allowed to retrieve the list of usages', function(done) {
                const filterRelatedPartyFields = function(req, callback) {
                    return callback();
                };

                testGetUsage(
                    filterRelatedPartyFields,
                    null,
                    (storeClient) => {
                        expect(storeClient.refreshUsage).not.toHaveBeenCalled();
                    },
                    {'relatedParty.id': DEFAULT_USER_ID},
                    done
                );
            });

            it('should call callback with error when retrieving list of usages and using invalid filters', function(done) {
                const error = {
                    status: 401,
                    message: 'Invalid filters'
                };

                const filterRelatedPartyFields = function(req, callback) {
                    return callback(error);
                };

                testGetUsage(
                    filterRelatedPartyFields,
                    error,
                    (storeClient) => {
                        expect(storeClient.refreshUsage).not.toHaveBeenCalled();
                    },
                    null,
                    done
                );
            });

            it('should pass validation when orderId and productId filters are included', function(done) {
                const utils = jasmine.createSpyObj('utils', ['validateLoggedIn']);
                utils.validateLoggedIn.and.callFake(function(req, callback) {
                    return callback();
                });

                const tmfUtils = jasmine.createSpyObj('tmfUtils', ['filterRelatedPartyFields']);
                tmfUtils.filterRelatedPartyFields.and.callFake(function(req, callback) {
                    return callback();
                });

                const storeClient = jasmine.createSpyObj('storeClient', ['refreshUsage']);
                storeClient.refreshUsage.and.callFake((o, p, cb) => {
                    cb(null);
                });

                const query = {
                    'usageCharacteristic.orderId': '1',
                    'usageCharacteristic.productId': '2',
                    'relatedParty.id': DEFAULT_USER_ID
                };

                const req = {
                    method: 'GET',
                    user: {partyId: DEFAULT_USER_ID},
                    query: query
                };

                const usageManagementAPI = getUsageManagementAPI({}, { storeClient: storeClient }, utils, tmfUtils);

                usageManagementAPI.checkPermissions(req, function(err) {
                    expect(err).toBeNull();
                    expect(utils.validateLoggedIn).toHaveBeenCalled();
                    expect(tmfUtils.filterRelatedPartyFields).toHaveBeenCalled();
                    done();
                });
            });

            it('should enable filtered pagination for usage specification lifecycle OR queries', function(done) {
                const utils = jasmine.createSpyObj('utils', ['validateLoggedIn']);
                utils.validateLoggedIn.and.callFake(function(req, callback) {
                    return callback();
                });

                const tmfUtils = jasmine.createSpyObj('tmfUtils', ['filterRelatedPartyFields']);
                tmfUtils.filterRelatedPartyFields.and.callFake(function(req, callback) {
                    return callback();
                });

                const req = {
                    method: 'GET',
                    user: { partyId: DEFAULT_USER_ID },
                    apiUrl: `/${config.endpoints.usage.path}/usageSpecification?lifecycleStatus=Retired,Obsolete&relatedParty.id=${DEFAULT_USER_ID}&limit=6`,
                    query: {
                        lifecycleStatus: 'Retired,Obsolete',
                        'relatedParty.id': DEFAULT_USER_ID,
                        limit: '6'
                    }
                };

                const usageManagementAPI = getUsageManagementAPI({}, {}, utils, tmfUtils);

                usageManagementAPI.checkPermissions(req, function(err) {
                    expect(err).toBeNull();
                    expect(req.apiUrl).toBe(`/${config.endpoints.usage.path}/usageSpecification?relatedParty.id=${DEFAULT_USER_ID}&limit=6`);
                    expect(req.query.lifecycleStatus).toBeUndefined();

                    const paginationConfig = usageManagementAPI.getFilteredPaginationConfig(req);
                    expect(paginationConfig).not.toBeNull();
                    expect(paginationConfig.fingerprint).toBe(`/${config.endpoints.usage.path}/usageSpecification|relatedParty.id=${DEFAULT_USER_ID}|obsolete,retired`);
                    expect(paginationConfig.predicate({
                        lifecycleStatus: 'Retired'
                    }, req)).toBe(true);
                    expect(paginationConfig.predicate({
                        lifecycleStatus: 'Launched'
                    }, req)).toBe(false);

                    done();
                });
            });

            it('should keep normal proxy behavior for usage specification single lifecycle queries', function(done) {
                const utils = jasmine.createSpyObj('utils', ['validateLoggedIn']);
                utils.validateLoggedIn.and.callFake(function(req, callback) {
                    return callback();
                });

                const tmfUtils = jasmine.createSpyObj('tmfUtils', ['filterRelatedPartyFields']);
                tmfUtils.filterRelatedPartyFields.and.callFake(function(req, callback) {
                    return callback();
                });

                const req = {
                    method: 'GET',
                    user: { partyId: DEFAULT_USER_ID },
                    apiUrl: `/${config.endpoints.usage.path}/usageSpecification?lifecycleStatus=Retired&relatedParty.id=${DEFAULT_USER_ID}&limit=6`,
                    query: {
                        lifecycleStatus: 'Retired',
                        'relatedParty.id': DEFAULT_USER_ID,
                        limit: '6'
                    }
                };

                const usageManagementAPI = getUsageManagementAPI({}, {}, utils, tmfUtils);

                usageManagementAPI.checkPermissions(req, function(err) {
                    expect(err).toBeNull();
                    expect(req.apiUrl).toBe(`/${config.endpoints.usage.path}/usageSpecification?lifecycleStatus=Retired&relatedParty.id=${DEFAULT_USER_ID}&limit=6`);
                    expect(usageManagementAPI.getFilteredPaginationConfig(req)).toBeNull();

                    done();
                });
            });
            it('should call callback with error when the user partyId does not match with the relatedparty.id of each usage document', function(done) {
                const error = {
                    status: 403,
                    message: 'invalid request'
                };

                const filterRelatedPartyFields = function(req, callback) {
                    return callback();
                };
                let query = {
                    user:{ partyId: 'wrong id'}
                }

                testGetUsage(
                    filterRelatedPartyFields,
                    error,
                    (storeClient) => {
                        expect(storeClient.refreshUsage).not.toHaveBeenCalled();
                    },
                    query,
                    done
                );
            });
        });

        /// ///////////////////////////////////////////////////////////////////////////////////////////
        /// /////////////////////////////////////// CREATION //////////////////////////////////////////
        /// ///////////////////////////////////////////////////////////////////////////////////////////

        describe('Creation', function() {
            const buildUtils = function() {
                const utils = jasmine.createSpyObj('utils', ['validateLoggedIn', 'updateBody', 'getAPIURL']);

                utils.validateLoggedIn.and.callFake(function(req, callback) {
                    return callback();
                });

                utils.getAPIURL.and.callFake(function(ssl, host, port, path) {
                    return `${ssl ? 'https' : 'http'}://${host}:${port}${path}`;
                });

                utils.updateBody.and.callFake(function(req, newBody) {
                    req.body = JSON.stringify(newBody);
                    req.headers['content-length'] = Buffer.byteLength(req.body);
                });

                return utils;
            };

            const buildTmfUtils = function(isValidStatusTransition) {
                const tmfUtils = jasmine.createSpyObj('tmfUtils', ['hasPartyRole', 'isValidStatusTransition']);
                tmfUtils.hasPartyRole.and.returnValue(true);
                tmfUtils.isValidStatusTransition.and.callFake(isValidStatusTransition || function() {
                    return true;
                });

                return tmfUtils;
            };

            const expectValidLastUpdate = function(value) {
                expect(value).toEqual(jasmine.any(String));
                expect(new Date(value).toISOString()).toEqual(value);
            };

            it('should set lastUpdate when creating a usage specification', function(done) {
                const body = {
                    name: 'Usage Spec',
                    relatedParty: [{
                        id: DEFAULT_USER_ID,
                        role: config.roles.seller
                    }]
                };

                const req = {
                    method: 'POST',
                    apiUrl: `/${config.endpoints.usage.path}/usageSpecification`,
                    headers: {},
                    body: JSON.stringify(body)
                };

                const usageManagementAPI = getUsageManagementAPI({}, {}, buildUtils(), buildTmfUtils());

                usageManagementAPI.checkPermissions(req, function(err) {
                    expect(err).toBeNull();

                    const parsedBody = JSON.parse(req.body);
                    expect(parsedBody.name).toEqual(body.name);
                    expectValidLastUpdate(parsedBody.lastUpdate);

                    done();
                });
            });

            it('should set lastUpdate when updating a usage specification', function(done) {
                const body = {
                    description: 'Updated usage spec'
                };

                const axios = jasmine.createSpyObj('axios', ['get']);
                axios.get.and.returnValue(Promise.resolve({
                    status: 200,
                    data: {
                        relatedParty: [{
                            id: DEFAULT_USER_ID,
                            role: config.roles.seller
                        }]
                    }
                }));

                const req = {
                    method: 'PATCH',
                    apiUrl: `/${config.endpoints.usage.path}/usageSpecification/spec-id`,
                    url: '/usageSpecification/spec-id',
                    user: {
                        partyId: DEFAULT_USER_ID
                    },
                    headers: {},
                    body: JSON.stringify(body)
                };

                const usageManagementAPI = getUsageManagementAPI({}, {}, buildUtils(), buildTmfUtils(), axios);

                usageManagementAPI.checkPermissions(req, function(err) {
                    expect(err).toBeNull();

                    const parsedBody = JSON.parse(req.body);
                    expect(parsedBody.description).toEqual(body.description);
                    expectValidLastUpdate(parsedBody.lastUpdate);

                    done();
                });
            });

            it('should allow valid lifecycle updates for usage specifications', function(done) {
                const axios = jasmine.createSpyObj('axios', ['get']);
                axios.get.and.returnValue(Promise.resolve({
                    status: 200,
                    data: {
                        lifecycleStatus: 'Active',
                        relatedParty: [{
                            id: DEFAULT_USER_ID,
                            role: config.roles.seller
                        }]
                    }
                }));

                const req = {
                    method: 'PATCH',
                    apiUrl: `/${config.endpoints.usage.path}/usageSpecification/spec-id`,
                    url: '/usageSpecification/spec-id',
                    user: {
                        partyId: DEFAULT_USER_ID
                    },
                    headers: {},
                    body: JSON.stringify({
                        lifecycleStatus: 'Retired'
                    })
                };

                const usageManagementAPI = getUsageManagementAPI({}, {}, buildUtils(), buildTmfUtils(), axios);

                usageManagementAPI.checkPermissions(req, function(err) {
                    expect(err).toBeNull();

                    const parsedBody = JSON.parse(req.body);
                    expect(parsedBody.lifecycleStatus).toEqual('Retired');
                    expectValidLastUpdate(parsedBody.lastUpdate);

                    done();
                });
            });

            it('should reject retiring a launched usage specification used by active or launched offers', function(done) {
                const axios = jasmine.createSpyObj('axios', ['get']);
                const responses = [
                    {
                        id: 'usage-spec-id',
                        lifecycleStatus: 'Launched',
                        relatedParty: [{
                            id: DEFAULT_USER_ID,
                            role: config.roles.seller
                        }]
                    },
                    [{
                        id: 'usage-price-id',
                        isBundle: false
                    }],
                    [{
                        id: 'price-plan-id',
                        isBundle: true
                    }],
                    [{
                        id: 'offer-id',
                        lifecycleStatus: 'Launched'
                    }]
                ];
                axios.get.and.callFake(function() {
                    return Promise.resolve({
                        status: 200,
                        data: responses.shift()
                    });
                });

                const req = {
                    method: 'PATCH',
                    apiUrl: `/${config.endpoints.usage.path}/usageSpecification/usage-spec-id`,
                    url: '/usageSpecification/usage-spec-id',
                    user: {
                        partyId: DEFAULT_USER_ID
                    },
                    headers: {},
                    body: JSON.stringify({
                        lifecycleStatus: 'Retired'
                    })
                };

                const usageManagementAPI = getUsageManagementAPI({}, {}, buildUtils(), buildTmfUtils(), axios);

                usageManagementAPI.checkPermissions(req, function(err) {
                    expect(err).toEqual({
                        status: 409,
                        message: 'The usage spec cannot be retired because it is being used by active or launched product offers'
                    });
                    expect(axios.get.calls.argsFor(1)[0]).toContain('/productOfferingPrice?usageSpecId=usage-spec-id');
                    expect(axios.get.calls.argsFor(2)[0]).toContain('/productOfferingPrice?bundledPopRelationship.id=usage-price-id');
                    expect(axios.get.calls.argsFor(3)[0]).toContain('/productOffering?productOfferingPrice.id=price-plan-id');

                    done();
                });
            });

            it('should allow retiring a launched usage specification when linked offers are retired or obsolete', function(done) {
                const axios = jasmine.createSpyObj('axios', ['get']);
                const responses = [
                    {
                        id: 'usage-spec-id',
                        lifecycleStatus: 'Launched',
                        relatedParty: [{
                            id: DEFAULT_USER_ID,
                            role: config.roles.seller
                        }]
                    },
                    [{
                        id: 'usage-price-id',
                        isBundle: false
                    }],
                    [{
                        id: 'price-plan-id',
                        isBundle: true
                    }],
                    [{
                        id: 'retired-offer-id',
                        lifecycleStatus: 'Retired'
                    }, {
                        id: 'obsolete-offer-id',
                        lifecycleStatus: 'Obsolete'
                    }]
                ];
                axios.get.and.callFake(function() {
                    return Promise.resolve({
                        status: 200,
                        data: responses.shift()
                    });
                });

                const req = {
                    method: 'PATCH',
                    apiUrl: `/${config.endpoints.usage.path}/usageSpecification/usage-spec-id`,
                    url: '/usageSpecification/usage-spec-id',
                    user: {
                        partyId: DEFAULT_USER_ID
                    },
                    headers: {},
                    body: JSON.stringify({
                        lifecycleStatus: 'Retired'
                    })
                };

                const usageManagementAPI = getUsageManagementAPI({}, {}, buildUtils(), buildTmfUtils(), axios);

                usageManagementAPI.checkPermissions(req, function(err) {
                    expect(err).toBeNull();

                    const parsedBody = JSON.parse(req.body);
                    expect(parsedBody.lifecycleStatus).toEqual('Retired');
                    expectValidLastUpdate(parsedBody.lastUpdate);

                    done();
                });
            });

            it('should paginate linked offers before retiring a launched usage specification', function(done) {
                const axios = jasmine.createSpyObj('axios', ['get']);
                const firstOfferPage = Array.from({ length: 100 }, function(_, index) {
                    return {
                        id: `retired-offer-${index}`,
                        lifecycleStatus: 'Retired'
                    };
                });
                const responses = [
                    {
                        id: 'usage-spec-id',
                        lifecycleStatus: 'Launched',
                        relatedParty: [{
                            id: DEFAULT_USER_ID,
                            role: config.roles.seller
                        }]
                    },
                    [{
                        id: 'price-plan-id',
                        isBundle: true
                    }],
                    firstOfferPage,
                    [{
                        id: 'launched-offer-id',
                        lifecycleStatus: 'Launched'
                    }]
                ];
                axios.get.and.callFake(function() {
                    return Promise.resolve({
                        status: 200,
                        data: responses.shift()
                    });
                });

                const req = {
                    method: 'PATCH',
                    apiUrl: `/${config.endpoints.usage.path}/usageSpecification/usage-spec-id`,
                    url: '/usageSpecification/usage-spec-id',
                    user: {
                        partyId: DEFAULT_USER_ID
                    },
                    headers: {},
                    body: JSON.stringify({
                        lifecycleStatus: 'Retired'
                    })
                };

                const usageManagementAPI = getUsageManagementAPI({}, {}, buildUtils(), buildTmfUtils(), axios);

                usageManagementAPI.checkPermissions(req, function(err) {
                    expect(err).toEqual({
                        status: 409,
                        message: 'The usage spec cannot be retired because it is being used by active or launched product offers'
                    });
                    expect(axios.get.calls.argsFor(2)[0]).toContain('limit=100&offset=0');
                    expect(axios.get.calls.argsFor(3)[0]).toContain('limit=100&offset=100');

                    done();
                });
            });

            it('should reject invalid lifecycle updates for usage specifications', function(done) {
                const axios = jasmine.createSpyObj('axios', ['get']);
                axios.get.and.returnValue(Promise.resolve({
                    status: 200,
                    data: {
                        lifecycleStatus: 'Launched',
                        relatedParty: [{
                            id: DEFAULT_USER_ID,
                            role: config.roles.seller
                        }]
                    }
                }));

                const req = {
                    method: 'PATCH',
                    apiUrl: `/${config.endpoints.usage.path}/usageSpecification/spec-id`,
                    url: '/usageSpecification/spec-id',
                    user: {
                        partyId: DEFAULT_USER_ID
                    },
                    headers: {},
                    body: JSON.stringify({
                        lifecycleStatus: 'Active'
                    })
                };

                const tmfUtils = buildTmfUtils(function() {
                    return false;
                });
                const usageManagementAPI = getUsageManagementAPI({}, {}, buildUtils(), tmfUtils, axios);

                usageManagementAPI.checkPermissions(req, function(err) {
                    expect(tmfUtils.isValidStatusTransition).toHaveBeenCalledWith('Launched', 'Active');
                    expect(err).toEqual({
                        status: 400,
                        message: 'Cannot transition from lifecycle status Launched to Active'
                    });

                    done();
                });
            });

            describe('Deletion', function() {
                const realTmfUtils = require('../../../lib/tmfUtils');
                const usageSpec = (lifecycleStatus) => ({
                    id: 'usage-spec-id',
                    lifecycleStatus: lifecycleStatus,
                    relatedParty: [{ id: DEFAULT_USER_ID, role: config.roles.seller }]
                });

                const testDelete = function(getResult, hasReferences, isOwner, expectedErr, done, apiPath) {
                    const axios = jasmine.createSpyObj('axios', ['get']);
                    axios.get.and.callFake(getResult);

                    const tmfUtils = buildTmfUtils();
                    tmfUtils.hasPartyRole.and.returnValue(isOwner);
                    tmfUtils.isActive = realTmfUtils.isActive;
                    tmfUtils.hasReferences = jasmine.createSpy('hasReferences').and.callFake(hasReferences);

                    const utils = buildUtils();
                    utils.methodNotAllowed = jasmine.createSpy('methodNotAllowed').and.callFake((req, callback) =>
                        callback({ status: 405, message: 'The HTTP method DELETE is not allowed in the accessed API' }));

                    const path = apiPath || '/usageSpecification/usage-spec-id';
                    const req = {
                        method: 'DELETE',
                        apiUrl: `/${config.endpoints.usage.path}${path}`,
                        url: path,
                        user: { partyId: DEFAULT_USER_ID },
                        headers: {},
                        body: {}
                    };

                    getUsageManagementAPI({}, {}, utils, tmfUtils, axios).checkPermissions(req, function(err) {
                        if (expectedErr) {
                            expect(err).toEqual(expectedErr);
                        } else {
                            expect(err).toBeFalsy();
                            expect(tmfUtils.hasReferences).toHaveBeenCalledWith([{
                                endpoint: config.endpoints.catalog,
                                path: '/productOfferingPrice?usageSpecId=usage-spec-id'
                            }]);
                        }
                        done();
                    });
                };

                const found = (body) => () => Promise.resolve({ status: 200, data: body });

                it('should allow to delete an owned Active usage spec not used by prices', function(done) {
                    testDelete(found(usageSpec('Active')), () => Promise.resolve(false), true, null, done);
                });

                it('should not allow to delete a usage spec used by prices', function(done) {
                    testDelete(found(usageSpec('Active')), () => Promise.resolve(true), true, {
                        status: 409,
                        message: 'The usage spec cannot be deleted because it is used by product offering prices'
                    }, done);
                });

                it('should return 500 when the prices using the usage spec cannot be checked', function(done) {
                    testDelete(found(usageSpec('Active')), () => Promise.reject(new Error('fail')), true, {
                        status: 500,
                        message: 'It was not possible to check if the usage spec is in use'
                    }, done);
                });

                ['Launched', 'Retired', 'Obsolete'].forEach((status) => {
                    it('should not allow to delete a ' + status + ' usage spec', function(done) {
                        testDelete(found(usageSpec(status)), () => Promise.resolve(false), true, {
                            status: 409,
                            message: 'Only usage specs in Active state can be deleted'
                        }, done);
                    });
                });

                it('should not allow to delete a non-owned usage spec', function(done) {
                    testDelete(found(usageSpec('Active')), () => Promise.resolve(false), false, {
                        status: 403,
                        message: 'Unauthorized to create/update non-owned usage specs'
                    }, done);
                });

                it('should return 404 when the usage spec does not exist', function(done) {
                    testDelete(() => Promise.reject({ response: { status: 404 } }), () => Promise.resolve(false), true, {
                        status: 404,
                        message: 'The required usage spec does not exist'
                    }, done);
                });

                ['/usage/usage-id', '/usageSpecification'].forEach((path) => {
                    it('should not allow to delete ' + path, function(done) {
                        testDelete(found({}), () => Promise.resolve(false), true, {
                            status: 405,
                            message: 'The HTTP method DELETE is not allowed in the accessed API'
                        }, done, path);
                    });
                });
            });

            const testValidateApiKey = function(findOne, headers, expectedErr, done) {
                const accountingService = jasmine.createSpyObj('accountingService', ['findOne']);
                accountingService.findOne.and.callFake(findOne);

                const usageManagementAPI = getUsageManagementAPI(accountingService, {}, {}, {});

                const req = {
                    method: 'POST',
                    headers: headers,
                    get: function(header) {
                        return this.headers[header];
                    }
                };

                usageManagementAPI.checkPermissions(req, function(err) {
                    expect(err).toEqual(expectedErr);

                    if (typeof findOne === Function) {
                        expect(accountingService.findOne).toHaveBeenCalled();
                    }

                    done();
                });
            };

        //     it('should reject requests without "X-API-KEY" header', function(done) {
        //         testValidateApiKey(() => {}, {}, { status: 401, message: 'Missing header "X-API-KEY"' }, done);
        //     });

        //     it('should return 500 when db fails', function(done) {
        //         const findOne = function(select, callback) {
        //             return callback('Error', {});
        //         };

        //         testValidateApiKey(
        //             findOne,
        //             { 'X-API-KEY': 'apiKey' },
        //             { status: 500, message: 'Error validating apiKey' },
        //             done
        //         );
        //     });

        //     it('should reject request with not valid API Key', function(done) {
        //         const findOne = function(select, callback) {
        //             return callback(null, null);
        //         };

        //         testValidateApiKey(
        //             findOne,
        //             { 'X-API-KEY': 'apiKey' },
        //             { status: 401, message: 'Invalid apikey' },
        //             done
        //         );
        //     });

        //     it('should reject request with an uncommitted API Key', function(done) {
        //         const findOne = function(select, callback) {
        //             return callback(null, { state: 'UNCOMMITTED' });
        //         };

        //         testValidateApiKey(
        //             findOne,
        //             { 'X-API-KEY': 'apiKey' },
        //             { status: 401, message: 'Apikey uncommitted' },
        //             done
        //         );
        //     });

        //     it('should admit the request when the API Key is valid', function(done) {
        //         const findOne = function(select, callback) {
        //             return callback(null, { state: 'COMMITTED' });
        //         };

        //         testValidateApiKey(findOne, { 'X-API-KEY': 'apiKey' }, null, done);
        //     });
         });

        describe('Post Validation', function() {
            const USAGE_URL = '/DSUsageManagement/api/usageManagement/v2/usage';

            const mockStoreClient = function() {
                const storeClient = jasmine.createSpyObj('storeClient', ['validateUsage']);
                storeClient.validateUsage.and.callFake(function(usageInfo, callback) {
                    return callback(null);
                });

                return storeClient;
            };

            describe('POST request', function() {
                const testPostValidation = function(apiUrl, shouldNotify, done) {
                    const storeClient = mockStoreClient();
                    const store = {
                        storeClient: storeClient
                    };

                    const req = {
                        method: 'POST',
                        status: 201,
                        body: '{}',
                        apiUrl: apiUrl
                    };

                    const usageManagementAPI = getUsageManagementAPI({}, store, {}, {});

                    usageManagementAPI.executePostValidation(req, function(err) {
                        expect(err).toBe(null);

                        if (shouldNotify) {
                            expect(storeClient.validateUsage).toHaveBeenCalled();
                        } else {
                            expect(storeClient.validateUsage).not.toHaveBeenCalled();
                        }

                        done();
                    });
                };

                it('should not notify when the request is not a POST to ../usage', function(done) {
                    testPostValidation('/DSUsageManagement/api/usageManagement/v2/usageSpecification', false, done);
                });

                it('should not notify the Store since executePostValidation is disabled', function(done) {
                    testPostValidation(USAGE_URL, false, done);
                });

                it('should not notify the Store since executePostValidation is disabled (path end with "/")', function(done) {
                    testPostValidation(USAGE_URL, false, done);
                });
            });
        });
    });
});
