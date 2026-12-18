/* Copyright (c) 2024 Future Internet Consulting and Development Solutions S.L.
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
const testUtils = require('../utils');
const { isAdmin } = require('../../lib/utils');

describe('Admin Controller', () => {

    const apiPath= ''
    const config = testUtils.getDefaultConfig();

    const utils = {
        config: config,
        isAdmin: function(user) {
            return user.roles.some(function(role) {
                return role.name.toLowerCase() === config.roles.admin.toLowerCase();
            });
        },
        log: function() {},
        getAPIProtocol: function() {
            return 'http';
        },
        getAPIPort: function() {
            return 1234;
        },
        getAPIHost: function() {
            return 'example.com';
        },
        getAPIPath: function() {
            return apiPath;
        },
        proxiedRequestHeaders: function() {
            return {
                Authorization: 'Bearer EXAMPLE',
                Accept: 'application/json'
            };
        },
        attachUserHeaders: function(headers, userInfo) {
            headers['X-Nick-Name'] = userInfo.partyId;
        }
    }

    let complianceValidationCache

    beforeEach(() => {
        complianceValidationCache = jasmine.createSpyObj('complianceValidationCache', ['lock', 'release', 'getByOwner'])
        complianceValidationCache.release.and.returnValue(Promise.resolve(true))
    })

    const getAdminInstance = function (axios, uuid, indexes, tmfUtils) {
        if (!indexes) {
            indexes = {
                indexes: {
                    search: async () => [],
                    updateDocument: async () => {},
                    indexDocument: async () => {}
                }
            }
        }

        if (!tmfUtils) {
            tmfUtils = {
                attachRelatedPartyObj: async (type, entity) => {
                    entity.relatedParty = [{
                        id: 'urn:organization:operator',
                        href: 'urn:organization:operator',
                        name: config.operatorId,
                        role: config.roles.seller,
                        '@referredType': 'Organization'
                    }, {
                        id: 'urn:organization:operator',
                        href: 'urn:organization:operator',
                        name: config.operatorId,
                        role: config.roles.sellerOperator,
                        '@referredType': 'Organization'
                    }]
                }
            }
        }

        let mocks = {
            'axios': axios,
            './../config': config,
            './../lib/utils': utils,
            './../lib/indexes': indexes,
            './../lib/tmfUtils': tmfUtils,
            './../lib/complianceValidationCache': {
                complianceValidationCache: complianceValidationCache
            }
        }

        if (uuid) {
            mocks.uuid = uuid
        }
        return proxyquire('../../controllers/admin', mocks).admin()
    }

    it('should redrect json request if the user is admin', (done) => {
        const data = {
            status: 'launched'
        }
        const body = JSON.stringify(data)

        const request = {
            headers: [],
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            apiUrl: '/admin/catalog/productSpec',
            method: 'PATCH',
            body: body
        }

        const axios = jasmine.createSpyObj('axios', ['request'])
        axios.request.and.returnValue(Promise.resolve({
            status: 200,
            headers: {
                'content-type': 'application/json'
            },
            data: data
        }))

        const response = jasmine.createSpyObj('res', ['status', 'setHeader', 'json'])

        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => {
                return resolve()
            })
        })

        const instance = getAdminInstance(axios)

        instance.checkPermissions(request, response)

        resPromise.then(() => {
            expect(axios.request).toHaveBeenCalledWith({
                url: 'http://example.com:1234/productSpec',
                method: 'PATCH',
                headers: {
                    Authorization: 'Bearer EXAMPLE',
                    Accept: 'application/json'
                },
                data: body
            })

            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.setHeader).toHaveBeenCalledWith('content-type', 'application/json')
            expect(response.json).toHaveBeenCalledWith(data)
            done()
        })
    })

    it('should redirect media request if the user is admin', (done) => {
        const request = {
            headers: {
                'if-modified-since': '',
                'if-none-match': ''
            },
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            apiUrl: '/admin/charging/media/uploadJob',
            method: 'PUT'
        }

        const axios = jasmine.createSpyObj('axios', ['request'])
        axios.request.and.returnValue(Promise.resolve({
            status: 200,
            headers: {
                'content-type': 'image/png'
            },
            data: {}
        }))

        const response = jasmine.createSpyObj('res', ['status', 'setHeader', 'write', 'end'])
        let resPromise = new Promise((resolve, reject) => {
            response.end.and.callFake(() => {
                return resolve()
            })
        })

        const instance = getAdminInstance(axios)

        instance.checkPermissions(request, response)

        resPromise.then(() => {
            expect(axios.request).toHaveBeenCalledWith({
                url: 'http://example.com:1234/media/uploadJob',
                method: 'PUT',
                headers: {
                    Authorization: 'Bearer EXAMPLE',
                    Accept: 'application/json',
                    'cache-control': 'no-cache'
                },
                responseType: 'arraybuffer'
            })

            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.setHeader).toHaveBeenCalledWith('content-type', 'image/png')
            expect(response.write).toHaveBeenCalledWith({})
            done()
        })
    })

    const testErrorManagement = (error, status, msg, done) => {
        const data = {
            status: 'launched'
        }
        const body = JSON.stringify(data)

        const request = {
            headers: [],
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            apiUrl: '/admin/catalog/productSpec',
            method: 'PATCH',
            body: body
        }

        const axios = jasmine.createSpyObj('axios', ['request'])
        axios.request.and.returnValue(Promise.reject(error))

        const response = jasmine.createSpyObj('res', ['status', 'setHeader', 'json'])

        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => {
                return resolve()
            })
        })

        const instance = getAdminInstance(axios)

        instance.checkPermissions(request, response)

        resPromise.then(() => {
            expect(axios.request).toHaveBeenCalledWith({
                url: 'http://example.com:1234/productSpec',
                method: 'PATCH',
                headers: {
                    Authorization: 'Bearer EXAMPLE',
                    Accept: 'application/json'
                },
                data: body
            })

            expect(response.status).toHaveBeenCalledWith(status)
            expect(response.setHeader).not.toHaveBeenCalled()
            expect(response.json).toHaveBeenCalledWith({
                error: msg
            })
            done()
        })
    }

    it('should return the error is raised by the API', (done) => {
        testErrorManagement({
            response: {
                status: 400,
                data: {
                    error: 'An error'
                }
            },
        }, 400, 'An error', done)
    })

    it('should return an error if there is a comunication failure', (done) => {
        testErrorManagement({}, 504, 'Service unreachable', done)
    })

    it('should return a 403 error if the user is not an admin', (done) => {
        const request = {
            user: {
                partyId: '1234',
                roles: []
            }
        }

        const axios = jasmine.createSpyObj('axios', ['request'])
        const response = jasmine.createSpyObj('res', ['status', 'setHeader', 'json'])

        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => {
                return resolve()
            })
        })

        const instance = getAdminInstance(axios)

        instance.checkPermissions(request, response)

        resPromise.then(() => {
            expect(axios.request).not.toHaveBeenCalled()

            expect(response.status).toHaveBeenCalledWith(403)
            expect(response.setHeader).not.toHaveBeenCalled()
            expect(response.json).toHaveBeenCalledWith({
                error: "You are not authorized to access admin endpoint"
            })
            done()
        })
    })

    const testCertificateUpload = function(user, done) {
        const vc = '1234567899'
        const data = {
            vc: vc
        }
        const body = JSON.stringify(data)

        const request = {
            headers: [],
            params: {
                specId: '1'
            },
            user: user,
            apiUrl: '/admin/uploadcertificate/1',
            method: 'PATCH',
            body: body
        }

        const respBody = {
            productSpecCharacteristic: [{
                name: 'char1'
            }, {
                name: 'Compliance:VC'
            }]
        }

        const axios = jasmine.createSpyObj('axios', ['request'])
        axios.request.and.returnValue(Promise.resolve({
            status: 200,
            headers: {
                'content-type': 'application/json'
            },
            data: respBody
        }))

        const response = jasmine.createSpyObj('res', ['status', 'setHeader', 'json'])

        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => {
                return resolve()
            })
        })

        const instance = getAdminInstance(axios, {
            v4: () => {
                return '1234'
            }
        })

        instance.uploadCertificate(request, response)

        resPromise.then(() => {
            expect(axios.request).toHaveBeenCalledTimes(2); // Check the number of calls

            expect(axios.request.calls.argsFor(0)).toEqual([{
                url: 'http://example.com:1234/productSpecification/1',
                method: 'GET'
            }]);

            expect(axios.request.calls.argsFor(1)).toEqual([{
                url: 'http://example.com:1234/productSpecification/1',
                method: 'PATCH',
                headers: {
                  'content-type': 'application/json'
                },
                data: {
                  productSpecCharacteristic: [
                    { name: 'char1' },
                    {
                      id: 'urn:ngsi-ld:characteristic:1234',
                      name: 'Compliance:VC',
                      productSpecCharacteristicValue: [
                        { isDefault: true, value: vc }
                      ]
                    }
                  ]
                }
            }]);

            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.setHeader).toHaveBeenCalledWith('content-type', 'application/json')
            expect(response.json).toHaveBeenCalledWith(respBody)
            expect(complianceValidationCache.release).toHaveBeenCalledWith('1')
            done()
        })
    }

    it('should allow to upload VC if the user is an admin', (done) => {
        testCertificateUpload({
            partyId: '1234',
            roles: [{
                name: config.roles.admin
            }]
        }, done)
    })

    it('should allow to upload VC if the user is a certifier', (done) => {
        testCertificateUpload({
            partyId: '1234',
            roles: [{
                name: config.roles.certifier,
            }]
        }, done)
    })

    it('should allow to upload VC if the user organization is certifier', (done) => {
        testCertificateUpload({
            partyId: '1234',
            roles: [],
            organizations: [{
                roles: [{
                    name: config.roles.seller
                }]
            }, {
                roles: [{
                    name: config.roles.certifier
                }]
            }]
        }, done)
    })

    const testCertificateError = (axios, request, code, msg, validator, done) => {
        const response = jasmine.createSpyObj('res', ['status', 'setHeader', 'json'])

        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => {
                return resolve()
            })
        })

        const instance = getAdminInstance(axios)

        instance.uploadCertificate(request, response)

        resPromise.then(() => {
            validator()

            expect(response.status).toHaveBeenCalledWith(code)
            expect(response.setHeader).not.toHaveBeenCalled()
            expect(response.json).toHaveBeenCalledWith({
                error: msg
            })
            done()
        })
    }

    const testUploadCertificateError = (request, code, msg, done) => {
        const axios = jasmine.createSpyObj('axios', ['request'])

        const validator = () => {
            expect(axios.request).not.toHaveBeenCalled()
        }
        testCertificateError(axios, request, code, msg, validator, done)
    }

    it('should fail if the user is not authorized to upload a VC certificate', (done) => {
        const request = {
            user: {
                partyId: '1234',
                roles: [],
                organizations: [{
                    roles: [{
                        name: config.roles.seller
                    }]
                }]
            }
        }

        testUploadCertificateError(request, 403, "You are not authorized to upload certificates", done)
    })

    it('should return an error if the body is not a valid JSON when uploading a VC', (done) => {
        const request = {
            headers: [],
            params: {
                specId: '1'
            },
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin,
                }]
            },
            apiUrl: '/admin/uploadcertificate/1',
            method: 'PATCH',
        }

        testUploadCertificateError(request, 400, "Invalid body", done)
    })

    it('should return an error if the VC is not provided', (done) => {
        const request = {
            headers: [],
            params: {
                specId: '1'
            },
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin,
                }]
            },
            apiUrl: '/admin/uploadcertificate/1',
            method: 'PATCH',
            body: '{}'
        }

        testUploadCertificateError(request, 400, "Missing VC", done)
    })

    it('should return an error if the product spec is not found', (done) => {
        const axios = jasmine.createSpyObj('axios', ['request'])
        axios.request.and.returnValue(Promise.reject({
            status: 404
        }))

        const request = {
            headers: [],
            params: {
                specId: '1'
            },
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin,
                }]
            },
            apiUrl: '/admin/uploadcertificate/1',
            method: 'PATCH',
            body: JSON.stringify({vc: '1234'})
        }

        const validator = () => {
            expect(axios.request).toHaveBeenCalled()
        }
        testCertificateError(axios, request, 404, "The product spec does not exists", validator, done)
    })

    it('should not release the compliance validation if the certificate upload fails', (done) => {
        const axios = jasmine.createSpyObj('axios', ['request'])
        axios.request.and.callFake((options) => {
            if (options.method === 'GET') {
                return Promise.resolve({ status: 200, headers: { 'content-type': 'application/json' }, data: { productSpecCharacteristic: [] } })
            }
            return Promise.reject({ response: { status: 500, data: { error: 'Internal error' } } })
        })

        const request = {
            headers: [],
            params: {
                specId: '1'
            },
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin,
                }]
            },
            apiUrl: '/admin/uploadcertificate/1',
            method: 'PATCH',
            body: JSON.stringify({vc: '1234'})
        }

        const validator = () => {
            expect(axios.request).toHaveBeenCalledTimes(2)
            expect(complianceValidationCache.release).not.toHaveBeenCalled()
        }
        testCertificateError(axios, request, 500, 'Internal error', validator, done)
    })

    it('should return the uploaded certificate response even if the compliance validation cannot be released', (done) => {
        complianceValidationCache.release.and.returnValue(Promise.reject(new Error('Mongo down')))

        testCertificateUpload({
            partyId: '1234',
            roles: [{
                name: config.roles.admin
            }]
        }, done)
    })

    it('should create a default catalog owned by the operator and persist it as default', (done) => {
        const createdCatalog = {
            id: 'catalog-1',
            name: 'Default Catalog',
            description: 'Main marketplace catalog'
        }
        const searchMock = jasmine.createSpy('search').and.returnValue(Promise.resolve([]))
        const indexMock = jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
        const indexes = {
            indexes: {
                search: searchMock,
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: indexMock
            }
        }

        const relatedParty = [{
            id: 'urn:organization:operator',
            href: 'urn:organization:operator',
            name: config.operatorId,
            role: config.roles.seller,
            '@referredType': 'Organization'
        }, {
            id: 'urn:organization:operator',
            href: 'urn:organization:operator',
            name: config.operatorId,
            role: config.roles.sellerOperator,
            '@referredType': 'Organization'
        }]
        const expectedCatalogBody = {
            name: 'Default Catalog',
            description: 'Main marketplace catalog',
            lifecycleStatus: 'Launched',
            relatedParty: relatedParty
        }
        const attachRelatedPartyObj = jasmine.createSpy('attachRelatedPartyObj').and.callFake(async (type, entity) => {
            entity.relatedParty = relatedParty
        })
        const tmfUtils = {
            attachRelatedPartyObj: attachRelatedPartyObj
        }

        const axios = jasmine.createSpyObj('axios', ['request'])
        axios.request.and.returnValue(Promise.resolve({
            status: 201,
            data: createdCatalog
        }))

        const request = {
            headers: {},
            user: {
                id: 'admin-user',
                partyId: 'urn:individual:admin',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify({
                name: ' Default Catalog ',
                description: ' Main marketplace catalog '
            })
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance(axios, { v4: () => 'default-doc-id' }, indexes, tmfUtils)
        instance.createDefaultCatalog(request, response)

        resPromise.then(() => {
            expect(attachRelatedPartyObj).toHaveBeenCalledWith('operatorCatalog', expectedCatalogBody, request.user)
            expect(axios.request).toHaveBeenCalledWith({
                url: 'http://example.com:1234/catalog',
                method: 'POST',
                headers: {
                    Authorization: 'Bearer EXAMPLE',
                    Accept: 'application/json',
                    'content-type': 'application/json',
                    'content-length': Buffer.byteLength(JSON.stringify(expectedCatalogBody)).toString()
                },
                data: expectedCatalogBody
            })
            expect(searchMock).toHaveBeenCalledWith('defaultcatalog', {})
            expect(indexMock).toHaveBeenCalledWith('defaultcatalog', 'default-doc-id', {
                default_id: 'catalog-1'
            })
            expect(response.status).toHaveBeenCalledWith(201)
            expect(response.json).toHaveBeenCalledWith(createdCatalog)
            done()
        })
    })

    it('should reject invalid default catalog creation payloads', (done) => {
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }
        const axios = jasmine.createSpyObj('axios', ['request'])

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify({
                name: ' ',
                description: ''
            })
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance(axios, null, indexes)
        instance.createDefaultCatalog(request, response)

        resPromise.then(() => {
            expect(response.status).toHaveBeenCalledWith(400)
            expect(response.json).toHaveBeenCalledWith({
                error: 'name is required and must be non-empty'
            })
            expect(axios.request).not.toHaveBeenCalled()
            expect(indexes.indexes.search).not.toHaveBeenCalled()
            done()
        })
    })

    it('should reject default catalog creation from non-admin users', (done) => {
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }
        const axios = jasmine.createSpyObj('axios', ['request'])

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.seller
                }]
            },
            body: JSON.stringify({
                name: 'Default Catalog',
                description: 'Main marketplace catalog'
            })
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance(axios, null, indexes)
        instance.createDefaultCatalog(request, response)

        resPromise.then(() => {
            expect(response.status).toHaveBeenCalledWith(403)
            expect(response.json).toHaveBeenCalledWith({
                error: 'You are not authorized to access admin endpoint'
            })
            expect(axios.request).not.toHaveBeenCalled()
            expect(indexes.indexes.search).not.toHaveBeenCalled()
            done()
        })
    })

    it('should create a default catalog without related party when the operator is not configured', (done) => {
        const createdCatalog = {
            id: 'catalog-without-operator',
            name: 'Default Catalog',
            description: 'Main marketplace catalog'
        }
        const expectedCatalogBody = {
            name: 'Default Catalog',
            description: 'Main marketplace catalog',
            lifecycleStatus: 'Launched'
        }
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }
        const tmfUtils = {
            attachRelatedPartyObj: jasmine.createSpy('attachRelatedPartyObj').and.returnValue(Promise.resolve())
        }
        const axios = jasmine.createSpyObj('axios', ['request'])
        axios.request.and.returnValue(Promise.resolve({
            status: 201,
            data: createdCatalog
        }))

        const request = {
            headers: {},
            user: {
                id: 'admin-user',
                partyId: 'urn:individual:admin',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify({
                name: 'Default Catalog',
                description: 'Main marketplace catalog'
            })
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance(axios, { v4: () => 'default-doc-id' }, indexes, tmfUtils)
        instance.createDefaultCatalog(request, response)

        resPromise.then(() => {
            expect(axios.request).toHaveBeenCalledWith({
                url: 'http://example.com:1234/catalog',
                method: 'POST',
                headers: {
                    Authorization: 'Bearer EXAMPLE',
                    Accept: 'application/json',
                    'content-type': 'application/json',
                    'content-length': Buffer.byteLength(JSON.stringify(expectedCatalogBody)).toString()
                },
                data: expectedCatalogBody
            })
            expect(indexes.indexes.indexDocument).toHaveBeenCalledWith('defaultcatalog', 'default-doc-id', {
                default_id: 'catalog-without-operator'
            })
            expect(response.status).toHaveBeenCalledWith(201)
            expect(response.json).toHaveBeenCalledWith(createdCatalog)
            done()
        })
    })

    it('should persist and return normalized search filters config in rooted mode', (done) => {
        const searchMock = jasmine.createSpy('search').and.returnValue(Promise.resolve([]))
        const updateMock = jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve())
        const indexMock = jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())

        const indexes = {
            indexes: {
                search: searchMock,
                updateDocument: updateMock,
                indexDocument: indexMock
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify({
                primaryCategoriesMode: 'rooted',
                primaryRootName: '  Main Root  ',
                filters: [{
                    name: '  Filter A  ',
                    source: 'configured',
                    children: [{
                        name: '  Option 1  '
                    }, {
                        name: 'Option 2',
                        label: 'Second option'
                    }]
                }, {
                    name: 'Filter B',
                    source: 'categoryRoot',
                    rootName: '  Root B  ',
                    children: []
                }]
            })
        }

        const expectedBody = {
            primaryCategoriesMode: 'rooted',
            primaryRootName: 'Main Root',
            filters: [{
                name: 'Filter A',
                source: 'configured',
                children: [{
                    name: 'Option 1'
                }, {
                    name: 'Option 2',
                    label: 'Second option'
                }]
            }, {
                name: 'Filter B',
                source: 'categoryRoot',
                offerFormPlacement: 'none',
                rootName: 'Root B'
            }]
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateSearchFiltersConfig(request, response)

        resPromise.then(() => {
            expect(searchMock).toHaveBeenCalledWith('config', { id: 'search-filters', limit: 1 })
            expect(updateMock).not.toHaveBeenCalled()
            expect(indexMock).toHaveBeenCalledWith('config', 'search-filters', {
                searchFilters: expectedBody
            })
            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json).toHaveBeenCalledWith(expectedBody)
            done()
        })
    })

    it('should normalize to empty rooted config in catalogFirstLevel mode', (done) => {
        const searchMock = jasmine.createSpy('search').and.returnValue(Promise.resolve([{
            id: 'doc-1',
            searchFilters: {
                primaryCategoriesMode: 'rooted'
            }
        }]))
        const updateMock = jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve())

        const indexes = {
            indexes: {
                search: searchMock,
                updateDocument: updateMock,
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify({
                primaryCategoriesMode: 'catalogFirstLevel',
                primaryRootName: 'Should be ignored',
                filters: [{
                    name: 'Will be removed',
                    source: 'configured'
                }]
            })
        }

        const expectedBody = {
            primaryCategoriesMode: 'catalogFirstLevel',
            primaryRootName: '',
            filters: []
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateSearchFiltersConfig(request, response)

        resPromise.then(() => {
            expect(updateMock).toHaveBeenCalledWith('config', 'doc-1', {
                searchFilters: expectedBody
            })
            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json).toHaveBeenCalledWith(expectedBody)
            done()
        })
    })

    it('should reject invalid search filters payload', (done) => {
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify({
                primaryCategoriesMode: 'rooted',
                primaryRootName: 'Main root',
                filters: [{
                    name: 'Filter A',
                    source: 'configured',
                    children: [{
                        name: 'Option 1',
                        source: 'configured'
                    }]
                }]
            })
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateSearchFiltersConfig(request, response)

        resPromise.then(() => {
            expect(response.status).toHaveBeenCalledWith(400)
            expect(response.json).toHaveBeenCalledWith({
                error: 'Invalid search filters payload',
                details: ['filters[0].children[0] must not include source']
            })
            expect(indexes.indexes.search).not.toHaveBeenCalled()
            done()
        })
    })

    it('should accept one category root search filter placed in general info', (done) => {
        const indexMock = jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: indexMock
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify({
                primaryCategoriesMode: 'rooted',
                primaryRootName: 'Main root',
                filters: [{
                    name: 'Business domain',
                    source: 'categoryRoot',
                    rootName: 'Domains',
                    offerFormPlacement: 'generalInfo'
                }]
            })
        }

        const expectedBody = {
            primaryCategoriesMode: 'rooted',
            primaryRootName: 'Main root',
            filters: [{
                name: 'Business domain',
                source: 'categoryRoot',
                offerFormPlacement: 'generalInfo',
                rootName: 'Domains'
            }]
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateSearchFiltersConfig(request, response)

        resPromise.then(() => {
            expect(indexMock).toHaveBeenCalledWith('config', 'search-filters', {
                searchFilters: expectedBody
            })
            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json).toHaveBeenCalledWith(expectedBody)
            done()
        })
    })

    it('should accept multiple category root search filters placed in category section', (done) => {
        const indexMock = jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: indexMock
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify({
                primaryCategoriesMode: 'rooted',
                primaryRootName: 'Main root',
                filters: [{
                    name: 'Domain',
                    source: 'categoryRoot',
                    rootName: 'Domains',
                    offerFormPlacement: 'categorySection'
                }, {
                    name: 'Technology',
                    source: 'categoryRoot',
                    rootName: 'Technologies',
                    offerFormPlacement: 'categorySection'
                }]
            })
        }

        const expectedBody = {
            primaryCategoriesMode: 'rooted',
            primaryRootName: 'Main root',
            filters: [{
                name: 'Domain',
                source: 'categoryRoot',
                offerFormPlacement: 'categorySection',
                rootName: 'Domains'
            }, {
                name: 'Technology',
                source: 'categoryRoot',
                offerFormPlacement: 'categorySection',
                rootName: 'Technologies'
            }]
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateSearchFiltersConfig(request, response)

        resPromise.then(() => {
            expect(indexMock).toHaveBeenCalledWith('config', 'search-filters', {
                searchFilters: expectedBody
            })
            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json).toHaveBeenCalledWith(expectedBody)
            done()
        })
    })

    it('should reject more than one general info search filter placement', (done) => {
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify({
                primaryCategoriesMode: 'rooted',
                primaryRootName: 'Main root',
                filters: [{
                    name: 'Domain',
                    source: 'categoryRoot',
                    rootName: 'Domains',
                    offerFormPlacement: 'generalInfo'
                }, {
                    name: 'Technology',
                    source: 'categoryRoot',
                    rootName: 'Technologies',
                    offerFormPlacement: 'generalInfo'
                }]
            })
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateSearchFiltersConfig(request, response)

        resPromise.then(() => {
            expect(response.status).toHaveBeenCalledWith(400)
            expect(response.json).toHaveBeenCalledWith({
                error: 'Invalid search filters payload',
                details: ['Only one filter may use offerFormPlacement generalInfo']
            })
            expect(indexes.indexes.search).not.toHaveBeenCalled()
            done()
        })
    })

    it('should reject offer form placements other than none on configured filters', (done) => {
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify({
                primaryCategoriesMode: 'rooted',
                primaryRootName: 'Main root',
                filters: [{
                    name: 'Configured general info',
                    source: 'configured',
                    offerFormPlacement: 'generalInfo',
                    children: []
                }, {
                    name: 'Configured category section',
                    source: 'configured',
                    offerFormPlacement: 'categorySection',
                    children: []
                }]
            })
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateSearchFiltersConfig(request, response)

        resPromise.then(() => {
            expect(response.status).toHaveBeenCalledWith(400)
            expect(response.json).toHaveBeenCalledWith({
                error: 'Invalid search filters payload',
                details: [
                    'filters[0].offerFormPlacement must be none when source is configured',
                    'filters[1].offerFormPlacement must be none when source is configured'
                ]
            })
            expect(indexes.indexes.search).not.toHaveBeenCalled()
            done()
        })
    })

    it('should preserve offer form placement through search filters update persistence', (done) => {
        const updateMock = jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve())
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([{
                    id: 'doc-1',
                    searchFilters: {
                        primaryCategoriesMode: 'rooted'
                    }
                }])),
                updateDocument: updateMock,
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify({
                primaryCategoriesMode: 'rooted',
                primaryRootName: 'Main root',
                filters: [{
                    name: 'Domain',
                    source: 'categoryRoot',
                    rootName: 'Domains',
                    offerFormPlacement: 'generalInfo'
                }, {
                    name: 'Technology',
                    source: 'categoryRoot',
                    rootName: 'Technologies',
                    offerFormPlacement: 'categorySection'
                }, {
                    name: 'Commercial model',
                    source: 'configured',
                    offerFormPlacement: 'none',
                    children: [{
                        name: 'Free'
                    }]
                }]
            })
        }

        const expectedBody = {
            primaryCategoriesMode: 'rooted',
            primaryRootName: 'Main root',
            filters: [{
                name: 'Domain',
                source: 'categoryRoot',
                offerFormPlacement: 'generalInfo',
                rootName: 'Domains'
            }, {
                name: 'Technology',
                source: 'categoryRoot',
                offerFormPlacement: 'categorySection',
                rootName: 'Technologies'
            }, {
                name: 'Commercial model',
                source: 'configured',
                children: [{
                    name: 'Free'
                }]
            }]
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateSearchFiltersConfig(request, response)

        resPromise.then(() => {
            expect(updateMock).toHaveBeenCalledWith('config', 'doc-1', {
                searchFilters: expectedBody
            })
            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json).toHaveBeenCalledWith(expectedBody)
            done()
        })
    })

    const setFeatureFlagDefaults = () => {
        config.purchaseEnabled = true
        config.dataSpaceEnabled = true
        config.catalogManagementEnabled = true
        config.dspEnabled = false
        config.quotesEnabled = true
        config.tenderingEnabled = true
        config.launchValidationEnabled = false
        config.tenderDevButtonsOpenCloseEnabled = false
        config.sovereigntyAssessmentEnabled = false
    }

    it('should persist and return effective feature flags config', (done) => {
        setFeatureFlagDefaults()

        const searchMock = jasmine.createSpy('search').and.returnValue(Promise.resolve([]))
        const updateMock = jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve())
        const indexMock = jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())

        const indexes = {
            indexes: {
                search: searchMock,
                updateDocument: updateMock,
                indexDocument: indexMock
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify({
                purchaseEnabled: false,
                catalogManagementEnabled: false,
                dspEnabled: true,
                quotesEnabled: false
            })
        }

        const expectedResponse = {
            purchaseEnabled: false,
            dataSpaceEnabled: true,
            catalogManagementEnabled: false,
            dspEnabled: true,
            quotesEnabled: false,
            tenderingEnabled: true,
            launchValidationEnabled: false,
            tenderDevButtonsOpenCloseEnabled: false,
            sovereigntyAssessmentEnabled: false
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateFeatureFlagsConfig(request, response)

        resPromise.then(() => {
            expect(searchMock).toHaveBeenCalledWith('config', { id: 'feature-flags', limit: 1 })
            expect(updateMock).not.toHaveBeenCalled()
            expect(indexMock).toHaveBeenCalledWith('config', 'feature-flags', {
                features: {
                    purchaseEnabled: false,
                    catalogManagementEnabled: false,
                    dspEnabled: true,
                    quotesEnabled: false
                }
            })
            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json).toHaveBeenCalledWith(expectedResponse)
            expect(config.purchaseEnabled).toBe(false)
            expect(config.catalogManagementEnabled).toBe(false)
            expect(config.dspEnabled).toBe(true)
            done()
        })
    })

    it('should merge feature flag updates and ignore retired flags stored in the database', (done) => {
        setFeatureFlagDefaults()

        const searchMock = jasmine.createSpy('search').and.returnValue(Promise.resolve([{
            id: 'doc-1',
            features: {
                purchaseEnabled: false,
                aiEnabled: true
            }
        }]))
        const updateMock = jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve())

        const indexes = {
            indexes: {
                search: searchMock,
                updateDocument: updateMock,
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify({
                dataSpaceEnabled: false,
                catalogManagementEnabled: false,
                launchValidationEnabled: true
            })
        }

        const expectedResponse = {
            purchaseEnabled: false,
            dataSpaceEnabled: false,
            catalogManagementEnabled: false,
            dspEnabled: false,
            quotesEnabled: true,
            tenderingEnabled: true,
            launchValidationEnabled: true,
            tenderDevButtonsOpenCloseEnabled: false,
            sovereigntyAssessmentEnabled: false
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateFeatureFlagsConfig(request, response)

        resPromise.then(() => {
            expect(updateMock).toHaveBeenCalledWith('config', 'doc-1', {
                features: {
                    purchaseEnabled: false,
                    dataSpaceEnabled: false,
                    catalogManagementEnabled: false,
                    launchValidationEnabled: true
                }
            })
            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json).toHaveBeenCalledWith(expectedResponse)
            expect(config.launchValidationEnabled).toBe(true)
            expect(config.catalogManagementEnabled).toBe(false)
            expect(config.dspEnabled).toBe(false)
            done()
        })
    })

    it('should reject invalid feature flags payload', (done) => {
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify({
                purchaseEnabled: 'false',
                httpsEnabled: false
            })
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateFeatureFlagsConfig(request, response)

        resPromise.then(() => {
            expect(response.status).toHaveBeenCalledWith(400)
            expect(response.json).toHaveBeenCalledWith({
                error: 'Invalid feature flags payload',
                details: ['purchaseEnabled must be a boolean', 'httpsEnabled is not a configurable feature flag']
            })
            expect(indexes.indexes.search).not.toHaveBeenCalled()
            done()
        })
    })

    it('should reject feature flag updates from non-admin users', (done) => {
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: 'Seller'
                }]
            },
            body: JSON.stringify({
                purchaseEnabled: false
            })
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateFeatureFlagsConfig(request, response)

        resPromise.then(() => {
            expect(response.status).toHaveBeenCalledWith(403)
            expect(response.json).toHaveBeenCalledWith({
                error: 'You are not authorized to access admin endpoint'
            })
            expect(indexes.indexes.search).not.toHaveBeenCalled()
            done()
        })
    })

    const getSearchConfigPayload = () => {
        return {
            searchUrl: 'https://example-search-engine',
            useQueryKeyword: false
        }
    }

    it('should persist and return sanitized search config', (done) => {
        const searchMock = jasmine.createSpy('search').and.returnValue(Promise.resolve([]))
        const updateMock = jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve())
        const indexMock = jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())

        const indexes = {
            indexes: {
                search: searchMock,
                updateDocument: updateMock,
                indexDocument: indexMock
            }
        }

        const payload = getSearchConfigPayload()
        payload.searchUrl = '  https://example-search-engine  '
        payload.useQueryKeyword = true

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify(payload)
        }

        const expectedResponse = {
            searchUrl: 'https://example-search-engine',
            useQueryKeyword: true
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateSearchConfig(request, response)

        resPromise.then(() => {
            expect(searchMock).toHaveBeenCalledWith('config', { id: 'search', limit: 1 })
            expect(updateMock).not.toHaveBeenCalled()
            expect(indexMock).toHaveBeenCalledWith('config', 'search', {
                search: expectedResponse
            })
            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json).toHaveBeenCalledWith(expectedResponse)
            expect(config.searchUrl).toBe(expectedResponse.searchUrl)
            expect(config.useQueryKeyword).toBe(true)
            done()
        })
    })

    it('should update existing search config', (done) => {
        const searchMock = jasmine.createSpy('search').and.returnValue(Promise.resolve([{
            id: 'search-doc',
            search: getSearchConfigPayload()
        }]))
        const updateMock = jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve())

        const indexes = {
            indexes: {
                search: searchMock,
                updateDocument: updateMock,
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const payload = {
            searchUrl: 'https://new-search-engine',
            useQueryKeyword: false
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify(payload)
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateSearchConfig(request, response)

        resPromise.then(() => {
            expect(updateMock).toHaveBeenCalledWith('config', 'search-doc', {
                search: payload
            })
            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json).toHaveBeenCalledWith(payload)
            expect(config.searchUrl).toBe(payload.searchUrl)
            expect(config.useQueryKeyword).toBe(false)
            done()
        })
    })

    it('should allow an empty stored search URL to disable search', (done) => {
        config.searchUrl = 'https://default-search-engine'

        const searchMock = jasmine.createSpy('search').and.returnValue(Promise.resolve([{
            id: 'search-doc',
            search: getSearchConfigPayload()
        }]))
        const updateMock = jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve())

        const indexes = {
            indexes: {
                search: searchMock,
                updateDocument: updateMock,
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const payload = {
            searchUrl: '   ',
            useQueryKeyword: false
        }

        const expectedResponse = {
            searchUrl: '',
            useQueryKeyword: false
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify(payload)
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateSearchConfig(request, response)

        resPromise.then(() => {
            expect(updateMock).toHaveBeenCalledWith('config', 'search-doc', {
                search: expectedResponse
            })
            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json).toHaveBeenCalledWith(expectedResponse)
            expect(config.searchUrl).toBe('')
            done()
        })
    })

    it('should return stored search config and default useQueryKeyword to false', (done) => {
        const searchMock = jasmine.createSpy('search').and.returnValue(Promise.resolve([{
            id: 'search-doc',
            search: {
                searchUrl: 'https://example-search-engine'
            }
        }]))

        const indexes = {
            indexes: {
                search: searchMock,
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            }
        }

        const expectedResponse = {
            searchUrl: 'https://example-search-engine',
            useQueryKeyword: false
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.getSearchConfig(request, response)

        resPromise.then(() => {
            expect(searchMock).toHaveBeenCalledWith('config', { id: 'search', limit: 1 })
            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json).toHaveBeenCalledWith(expectedResponse)
            expect(config.searchUrl).toBe(expectedResponse.searchUrl)
            expect(config.useQueryKeyword).toBe(false)
            done()
        })
    })

    it('should return config.js search URL when no search config is stored', (done) => {
        config.searchUrl = 'https://default-search-engine'
        config.useQueryKeyword = true

        const searchMock = jasmine.createSpy('search').and.returnValue(Promise.resolve([]))

        const indexes = {
            indexes: {
                search: searchMock,
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            }
        }

        const expectedResponse = {
            searchUrl: 'https://default-search-engine',
            useQueryKeyword: false
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.getSearchConfig(request, response)

        resPromise.then(() => {
            expect(searchMock).toHaveBeenCalledWith('config', { id: 'search', limit: 1 })
            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json).toHaveBeenCalledWith(expectedResponse)
            done()
        })
    })

    it('should return empty search defaults when an existing search config document has no search section', (done) => {
        config.searchUrl = 'https://default-search-engine'
        config.useQueryKeyword = true

        const searchMock = jasmine.createSpy('search').and.returnValue(Promise.resolve([{
            id: 'search-doc'
        }]))

        const indexes = {
            indexes: {
                search: searchMock,
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            }
        }

        const expectedResponse = {
            searchUrl: '',
            useQueryKeyword: false
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.getSearchConfig(request, response)

        resPromise.then(() => {
            expect(searchMock).toHaveBeenCalledWith('config', { id: 'search', limit: 1 })
            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json).toHaveBeenCalledWith(expectedResponse)
            expect(config.searchUrl).toBe('')
            expect(config.useQueryKeyword).toBe(false)
            done()
        })
    })

    it('should reject invalid search config payload', (done) => {
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify({
                searchUrl: 42,
                useQueryKeyword: 'false'
            })
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateSearchConfig(request, response)

        resPromise.then(() => {
            expect(response.status).toHaveBeenCalledWith(400)
            expect(response.json).toHaveBeenCalledWith({
                error: 'Invalid search config payload',
                details: [
                    'searchUrl is required and must be a string',
                    'useQueryKeyword is required and must be a boolean'
                ]
            })
            expect(indexes.indexes.search).not.toHaveBeenCalled()
            done()
        })
    })

    it('should reject search config reads from non-admin users', (done) => {
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: 'Seller'
                }]
            }
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.getSearchConfig(request, response)

        resPromise.then(() => {
            expect(response.status).toHaveBeenCalledWith(403)
            expect(response.json).toHaveBeenCalledWith({
                error: 'You are not authorized to access admin endpoint'
            })
            expect(indexes.indexes.search).not.toHaveBeenCalled()
            done()
        })
    })

    it('should reject search config updates from non-admin users', (done) => {
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: 'Seller'
                }]
            },
            body: JSON.stringify(getSearchConfigPayload())
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateSearchConfig(request, response)

        resPromise.then(() => {
            expect(response.status).toHaveBeenCalledWith(403)
            expect(response.json).toHaveBeenCalledWith({
                error: 'You are not authorized to access admin endpoint'
            })
            expect(indexes.indexes.search).not.toHaveBeenCalled()
            done()
        })
    })

    const getAnalyticsConfigPayload = () => {
        return {
            analytics: 'https://dome-monitoring.eurodyn.com',
            analyticsEnabled: true,
            analyticsDashboards: [{
                label: 'Spend Analysis',
                dashboardId: '17a4cbd6-9f8f-4414-ac72-7701f5217b51',
                roles: ['all']
            }, {
                label: 'Traffic Analysis',
                dashboardId: '0cd86a99-2d3d-438f-84be-508c4725a5f5',
                roles: ['seller']
            }, {
                label: 'Financial Analysis',
                dashboardId: '945ed89c-13ce-4553-afc9-12ec18d14064',
                roles: ['orgAdmin']
            }, {
                label: 'Usage Monitor',
                dashboardId: '566cf4c8-e033-43ef-b8fb-24ae7067b416',
                roles: ['admin']
            }],
            analyticsSuperset: {
                guestTokenPath: '/api/v1/dome/guest_token/'
            }
        }
    }

    it('should persist and return sanitized analytics config', (done) => {
        const searchMock = jasmine.createSpy('search').and.returnValue(Promise.resolve([]))
        const updateMock = jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve())
        const indexMock = jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())

        const indexes = {
            indexes: {
                search: searchMock,
                updateDocument: updateMock,
                indexDocument: indexMock
            }
        }

        const payload = getAnalyticsConfigPayload()
        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify(payload)
        }

        const expectedResponse = {
            analytics: payload.analytics,
            analyticsEnabled: payload.analyticsEnabled,
            analyticsDashboards: payload.analyticsDashboards,
            analyticsSuperset: {
                guestTokenPath: payload.analyticsSuperset.guestTokenPath
            }
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateAnalyticsConfig(request, response)

        resPromise.then(() => {
            expect(searchMock).toHaveBeenCalledWith('config', { id: 'analytics', limit: 1 })
            expect(updateMock).not.toHaveBeenCalled()
            expect(indexMock).toHaveBeenCalledWith('config', 'analytics', {
                analytics: payload
            })
            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json).toHaveBeenCalledWith(expectedResponse)
            expect(config.analytics).toBe(payload.analytics)
            expect(config.analyticsEnabled).toBe(true)
            expect(config.analyticsSuperset.url).toBe(config.analytics)
            expect(config.analyticsSuperset.guestTokenPath).toBe(payload.analyticsSuperset.guestTokenPath)
            done()
        })
    })

    it('should update the configured Superset guest token path', (done) => {
        const payload = getAnalyticsConfigPayload()
        payload.analyticsSuperset.guestTokenPath = '/custom/dome/guest_token/'

        const searchMock = jasmine.createSpy('search').and.returnValue(Promise.resolve([{
            id: 'analytics-doc',
            analytics: getAnalyticsConfigPayload()
        }]))
        const updateMock = jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve())

        const indexes = {
            indexes: {
                search: searchMock,
                updateDocument: updateMock,
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify(payload)
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateAnalyticsConfig(request, response)

        resPromise.then(() => {
            expect(updateMock).toHaveBeenCalledWith('config', 'analytics-doc', {
                analytics: payload
            })
            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json.calls.mostRecent().args[0].analyticsSuperset.guestTokenPath).toBe('/custom/dome/guest_token/')
            expect(config.analyticsSuperset.guestTokenPath).toBe('/custom/dome/guest_token/')
            done()
        })
    })

    it('should return sanitized analytics config', (done) => {
        const payload = getAnalyticsConfigPayload()
        const searchMock = jasmine.createSpy('search').and.returnValue(Promise.resolve([{
            id: 'analytics',
            analytics: payload
        }]))

        const indexes = {
            indexes: {
                search: searchMock,
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            }
        }

        const expectedResponse = {
            analytics: payload.analytics,
            analyticsEnabled: payload.analyticsEnabled,
            analyticsDashboards: payload.analyticsDashboards,
            analyticsSuperset: {
                guestTokenPath: payload.analyticsSuperset.guestTokenPath
            }
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.getAnalyticsConfig(request, response)

        resPromise.then(() => {
            expect(searchMock).toHaveBeenCalledWith('config', { id: 'analytics', limit: 1 })
            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json).toHaveBeenCalledWith(expectedResponse)
            done()
        })
    })

    it('should convert a stored legacy analytics dashboards object into the dashboards list', (done) => {
        const storedConfig = getAnalyticsConfigPayload()
        storedConfig.analyticsDashboards = {
            businessInsightsNonLear: '0cd86a99-2d3d-438f-84be-508c4725a5f5',
            businessInsightsLear: '945ed89c-13ce-4553-afc9-12ec18d14064',
            usageMonitor: '566cf4c8-e033-43ef-b8fb-24ae7067b416'
        }

        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([{
                    id: 'analytics',
                    analytics: storedConfig
                }])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            }
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.getAnalyticsConfig(request, response)

        resPromise.then(() => {
            const expectedDashboards = [{
                label: 'Traffic Analysis',
                dashboardId: '0cd86a99-2d3d-438f-84be-508c4725a5f5',
                roles: ['seller']
            }, {
                label: 'Financial Analysis',
                dashboardId: '945ed89c-13ce-4553-afc9-12ec18d14064',
                roles: ['orgAdmin']
            }, {
                label: 'Usage Monitor',
                dashboardId: '566cf4c8-e033-43ef-b8fb-24ae7067b416',
                roles: ['admin']
            }]

            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json.calls.mostRecent().args[0].analyticsDashboards).toEqual(expectedDashboards)
            expect(config.analyticsDashboards).toEqual(expectedDashboards)
            done()
        })
    })

    it('should reject a legacy analytics dashboards object on update', (done) => {
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const payload = getAnalyticsConfigPayload()
        payload.analyticsDashboards = {
            businessInsightsNonLear: '0cd86a99-2d3d-438f-84be-508c4725a5f5'
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify(payload)
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateAnalyticsConfig(request, response)

        resPromise.then(() => {
            expect(response.status).toHaveBeenCalledWith(400)
            expect(response.json).toHaveBeenCalledWith({
                error: 'Invalid analytics config payload',
                details: ['analyticsDashboards must be a list']
            })
            expect(indexes.indexes.search).not.toHaveBeenCalled()
            done()
        })
    })

    it('should reject invalid analytics dashboards entries on update', (done) => {
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const payload = getAnalyticsConfigPayload()
        payload.analyticsDashboards[1].dashboardId = payload.analyticsDashboards[0].dashboardId
        payload.analyticsDashboards[2].roles = []

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify(payload)
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateAnalyticsConfig(request, response)

        resPromise.then(() => {
            expect(response.status).toHaveBeenCalledWith(400)
            expect(response.json).toHaveBeenCalledWith({
                error: 'Invalid analytics config payload',
                details: [
                    'analyticsDashboards[1].dashboardId is duplicated',
                    'analyticsDashboards[2].roles must be a non-empty list'
                ]
            })
            expect(indexes.indexes.search).not.toHaveBeenCalled()
            done()
        })
    })

    it('should return config.js analytics config when no analytics config is stored', (done) => {
        const payload = getAnalyticsConfigPayload()
        config.analytics = payload.analytics
        config.analyticsEnabled = payload.analyticsEnabled
        config.analyticsDashboards = payload.analyticsDashboards
        config.analyticsSuperset = payload.analyticsSuperset
        config.analyticsSuperset.url = config.analytics

        const searchMock = jasmine.createSpy('search').and.returnValue(Promise.resolve([]))

        const indexes = {
            indexes: {
                search: searchMock,
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            }
        }

        const expectedResponse = {
            analytics: payload.analytics,
            analyticsEnabled: payload.analyticsEnabled,
            analyticsDashboards: payload.analyticsDashboards,
            analyticsSuperset: {
                guestTokenPath: payload.analyticsSuperset.guestTokenPath
            }
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.getAnalyticsConfig(request, response)

        resPromise.then(() => {
            expect(searchMock).toHaveBeenCalledWith('config', { id: 'analytics', limit: 1 })
            expect(response.status).toHaveBeenCalledWith(200)
            expect(response.json).toHaveBeenCalledWith(expectedResponse)
            done()
        })
    })

    it('should reject invalid analytics config payload', (done) => {
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const payload = getAnalyticsConfigPayload()
        delete payload.analytics
        delete payload.analyticsEnabled
        payload.analyticsSuperset.guestTokenPath = ''

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: config.roles.admin
                }]
            },
            body: JSON.stringify(payload)
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateAnalyticsConfig(request, response)

        resPromise.then(() => {
            expect(response.status).toHaveBeenCalledWith(400)
            expect(response.json).toHaveBeenCalledWith({
                error: 'Invalid analytics config payload',
                details: [
                    'analytics is required and must be non-empty',
                    'analyticsEnabled is required and must be a boolean',
                    'analyticsSuperset.guestTokenPath is required and must be non-empty'
                ]
            })
            expect(indexes.indexes.search).not.toHaveBeenCalled()
            done()
        })
    })

    it('should reject analytics config reads from non-admin users', (done) => {
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: 'Seller'
                }]
            }
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.getAnalyticsConfig(request, response)

        resPromise.then(() => {
            expect(response.status).toHaveBeenCalledWith(403)
            expect(response.json).toHaveBeenCalledWith({
                error: 'You are not authorized to access admin endpoint'
            })
            expect(indexes.indexes.search).not.toHaveBeenCalled()
            done()
        })
    })

    it('should reject analytics config updates from non-admin users', (done) => {
        const indexes = {
            indexes: {
                search: jasmine.createSpy('search').and.returnValue(Promise.resolve([])),
                updateDocument: jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve()),
                indexDocument: jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve())
            }
        }

        const request = {
            user: {
                partyId: '1234',
                roles: [{
                    name: 'Seller'
                }]
            },
            body: JSON.stringify(getAnalyticsConfigPayload())
        }

        const response = jasmine.createSpyObj('res', ['status', 'json'])
        let resPromise = new Promise((resolve, reject) => {
            response.json.and.callFake(() => resolve())
        })

        const instance = getAdminInstance({}, null, indexes)
        instance.updateAnalyticsConfig(request, response)

        resPromise.then(() => {
            expect(response.status).toHaveBeenCalledWith(403)
            expect(response.json).toHaveBeenCalledWith({
                error: 'You are not authorized to access admin endpoint'
            })
            expect(indexes.indexes.search).not.toHaveBeenCalled()
            done()
        })
    })
})
