/* Copyright (c) 2015 CoNWeT Lab., Universidad Politécnica de Madrid
 *
 * Copyright (c) 2023 Future Internet Consulting and Development Solutions S.L.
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

const deepcopy = require('deepcopy');
const nock = require('nock');
const proxyquire = require('proxyquire');
const md5 = require('blueimp-md5');
const testUtils = require('../../utils');
const realTmfUtils = require('../../../lib/tmfUtils');

// ERRORS
const INVALID_METHOD = 'The HTTP method DELETE is not allowed in the accessed API';
const INVALID_METHOD_PUT = 'The HTTP method PUT is not allowed in the accessed API';
const PARENT_ID_INCLUDED = 'Parent ID cannot be included when the category is root';
const MISSING_PARENT_ID = 'Non-root categories must contain a parent category';
const FAILED_TO_RETRIEVE = 'The TMForum APIs fails to retrieve the object you are trying to update/delete';
const NEED_AUTHENTICATION = 'You need to be authenticated to create/update/delete resources';
const INVALID_JSON = 'The provided body is not a valid JSON';
const CREATE_OFFERING_FOR_NON_OWNED_PRODUCT = 'You are not allowed to create offerings for products you do not own';
const UPDATE_OFFERING_WITH_NON_OWNED_PRODUCT = 'You are not allowed to update offerings for products you do not own';
const INVALID_PRODUCT = 'The attached product cannot be read or does not exist';
const INVALID_USER_CREATE = 'The user making the request and the specified owner are not the same user';
const INVALID_USER_UPDATE = 'The user making the request is not the owner of the accessed resource';
const OFFERS_NOT_RETIRED_PRODUCT = 'All the attached offerings must be retired or obsolete to retire a product';
const OFFERS_NOT_RETIRED_CATALOG = 'All the attached offerings must be retired or obsolete to retire a catalog';
const OFFERS_NOT_OBSOLETE_PRODUCT = 'All the attached offerings must be obsolete to make a product obsolete';
const OFFERS_NOT_OBSOLETE_CATALOG = 'All the attached offerings must be obsolete to make a catalog obsolete';
const ONLY_ADMINS_MODIFY_CATEGORIES = 'Only administrators can modify categories';
const OFFERINGS_NOT_RETRIEVED = 'Attached offerings cannot be retrieved';
const CATEGORY_EXISTS = 'This category already exists';
const CATEGORIES_CANNOT_BE_CHECKED = 'It was impossible to check if the provided category already exists';
const CATEGORY_NAME_MISSING = 'Category name is mandatory';
const CATALOG_CANNOT_BE_CHECKED = 'It was impossible to check if there is another catalog with the same name';
const CATALOG_EXISTS = 'This catalog name is already taken';
const CATALOG_INVALID_CHARS = 'Invalid format, these characters have been temporarily disabled';
const RSS_CANNOT_BE_ACCESSED = 'An unexpected error in the RSS API prevented your request to be processed';
const INVALID_PRODUCT_CLASS = 'The provided productClass does not specify a valid revenue sharing model';
const MISSING_PRODUCT_SPEC = 'Product offerings must contain a productSpecification';
const MISSING_HREF_PRODUCT_SPEC = 'Missing required field href in product specification';
const BUNDLED_OFFERING_NOT_BUNDLE = 'Product offerings which are not a bundle cannot contain a bundled product offering';
const INVALID_BUNDLE_WITH_PRODUCT = 'Product offering bundles cannot contain a product specification';
const INVALID_BUNDLE_MISSING_OFF = 'Product offering bundles must contain at least two bundled offerings';
const INVALID_BUNDLE_STATUS =
    'It is not allowed to update bundle related attributes (isBundle, bundledProductSpecification) in launched products';
const INVALID_BUNDLE_MISSING_OFF_HREF = 'Missing required field href in bundled offering';
const OFF_BUNDLE_FAILED_TO_RETRIEVE = 'The bundled offering urn:offering:1 cannot be accessed or does not exists';
const OFF_BUNDLE_IN_BUNDLE = 'Product offering bundles cannot include another bundle';
const UNAUTHORIZED_OFF_BUNDLE = 'You are not allowed to bundle offerings you do not own';
const MISSING_BUNDLE_PRODUCTS = 'Product spec bundles must contain at least two bundled product specs';
const MISSING_HREF_BUNDLE_INFO = 'Missing required field href in bundleProductSpecification';
const UNAUTHORIZED_BUNDLE = 'You are not authorized to include the product spec 3 in a product spec bundle';
const BUNDLE_INSIDE_BUNDLE = 'It is not possible to include a product spec bundle in another product spec bundle';
const INVALID_BUNDLED_PRODUCT_STATUS = 'Only Active or Launched product specs can be included in a bundle';
const INVALID_RELATED_PARTY = 'The field "relatedParty" can not be modified';
const INVALID_CATEGORY_ID = 'Invalid category with id: ';
const CATEGORY_CANNOT_BE_CHECKED = ['It was impossible to check if the category with id: ', ' already exists'];

const INVALID_S_LAUNCH = 'It is not allowed to launch a product spec without launching service spec previously'
const INVALID_R_LAUNCH = 'It is not allowed to launch a product spec without launching resource spec previously'
const INVALID_S_API = 'Error getting service specification through the API'
const INVALID_R_API = 'Error getting resource specification through the API'
const INVALID_CHARACTERISTIC_REMOVAL = 'Product specification characteristics can only be removed from active product specifications'
const INVALID_PRICE_PLAN_CONSTRAINT_PROFILE = 'A price plan with prodSpecCharValueUse cannot reference a constraint';
const INVALID_FREE_PLAN = 'A one-time charge of 0 must be the only component in the price plan.';
const INVALID_PRODUCT_CHARACTERISTICS = 'Invalid product spec characteristics';
const INVALID_PRODUCT_IMAGE_TYPE = 'Product profile picture must use a valid image format (SVG, PNG, JPEG or GIF)';
const COMPLIANCE_CERTIFICATE = 'Y2VydGlmaWNhdGU=';
const COMPLIANCE_CERTIFICATE_PEM = '-----BEGIN CERTIFICATE-----\n' +
    COMPLIANCE_CERTIFICATE +
    '\n-----END CERTIFICATE-----';
const COMPLIANCE_ORGANIZATION_IDENTIFIER = 'VATES-B60645900';
const COMPLIANCE_ISSUER = 'did:elsi:' + COMPLIANCE_ORGANIZATION_IDENTIFIER;

describe('Catalog API', function() {
    var config = testUtils.getDefaultConfig();
    const basepath = '/catalog'
    const serviceLaunchFail= 0
    const resourceLaunchFail= 1
    var getCatalogApi = function(
        storeClient,
        tmfUtils,
        utils,
        rssClient,
        indexes,
        async,
        searchEngine,
        partyClient,
        jwt,
        x509Certificate,
        complianceValidationCache
    ) {
        storeClient = storeClient || {};
        storeClient.storeClient = storeClient.storeClient || {};
        ['updateProduct', 'updateOffering'].forEach((method) => {
            if (!storeClient.storeClient[method]) {
                storeClient.storeClient[method] = jasmine.createSpy(method).and.callFake((body, user, callback) => callback(null, { status: 200 }));
            }
        });

        if (!rssClient) {
            rssClient = {};
        }

        if (!indexes) {
            indexes = {};
        }

        if (!async) {
            async = {};
        }

        const stubs = {
            './../../config': config,
            './../../lib/logger': testUtils.emptyLogger,
            './../../lib/store': storeClient,
            './../../lib/rss': rssClient,
            './../../lib/tmfUtils': tmfUtils,
            './../../lib/utils': utils,
            './../../lib/indexes': {indexes},
            async: async
        }

        if (searchEngine) {
            stubs['../../lib/search'] = { searchEngine: searchEngine };
        }
        if (partyClient) {
            stubs['./../../lib/party'] = { partyClient: partyClient };
        }
        if (jwt) {
            stubs.jsonwebtoken = jwt;
        }
        if (x509Certificate) {
            stubs.crypto = { X509Certificate: x509Certificate };
        }
        if (complianceValidationCache) {
            stubs['./../../lib/complianceValidationCache'] = { complianceValidationCache: complianceValidationCache };
        }

        // load config depending on utils
        return proxyquire('../../../controllers/tmf-apis/catalog', stubs).catalog;
    };

    const buildComplianceVerifier = function(productSpecId, options) {
        options = options || {};
        const credentialSubject = {
            id: options.subjectId === undefined ? productSpecId : options.subjectId
        };
        if (!options.missingLabel) {
            credentialSubject['gx:labelLevel'] = options.label || 'BL';
        }

        const credential = {
            type: options.types || ['gx:LabelCredential', 'VerifiableCredential'],
            credentialSubject: credentialSubject
        };
        if (options.missingSubject) {
            delete credential.credentialSubject;
        }
        const payload = options.directCredentialPayload ? credential : {};
        Object.assign(payload, options.jwtDates);
        if (!options.directCredentialPayload) {
            payload[options.credentialProperty || 'vc'] = credential;
        }
        if (!options.missingIssuer) {
            const issuer = options.issuer === undefined ? COMPLIANCE_ISSUER : options.issuer;
            if (options.directCredentialPayload || options.credentialIssuer) {
                credential.issuer = options.credentialIssuer || { id: issuer };
            } else {
                payload.iss = issuer;
            }
        }

        const certificateSubject = {};
        if (!options.missingOrganizationIdentifier) {
            certificateSubject.organizationIdentifier = options.organizationIdentifier === undefined
                ? COMPLIANCE_ORGANIZATION_IDENTIFIER
                : options.organizationIdentifier;
        }
        const x509Certificate = jasmine.createSpy('X509Certificate').and.callFake(function() {
            if (options.invalidCertificate) {
                throw new Error('Invalid certificate');
            }
            return {
                toLegacyObject: function() {
                    return { subject: certificateSubject };
                }
            };
        });

        const jwt = {
            decode: jasmine.createSpy('decodeComplianceCredential').and.returnValue(
                options.decoded === undefined
                    ? { header: { alg: 'RS256', x5c: [COMPLIANCE_CERTIFICATE] }, signature: 'test-signature' }
                    : options.decoded
            ),
            verify: jasmine.createSpy('verifyComplianceCredential')
        };
        if (options.verifyError) {
            jwt.verify.and.throwError(options.verifyError);
        } else {
            jwt.verify.and.returnValue(payload);
        }

        return {
            jwt: jwt,
            x509Certificate: x509Certificate
        };
    };

    beforeEach(function() {
        nock.cleanAll();
    });

    /// ///////////////////////////////////////////////////////////////////////////////////////////
    /// ////////////////////////////////////////// GET ////////////////////////////////////////////
    /// ///////////////////////////////////////////////////////////////////////////////////////////

    it('should call OK callback on GET requests', function(done) {
        var catalogApi = getCatalogApi({}, {}, {});

        var req = {
            method: 'GET'
            // user: { roles: [] }
        };

        catalogApi.checkPermissions(req, function() {
            // Callback function. It's called without arguments...
            done();
        });
    });

    it('should use external search on GET productOffering requests with filter-only category.id params', function(done) {
        const previousSearchUrl = config.searchUrl;
        config.searchUrl = 'http://search.com';

        const searchMethod = jasmine.createSpy('search').and.returnValue(Promise.resolve({ hits: [
            { id: 'id-1' },
            { id: 'id-2' }
        ] }));

        var catalogApi = getCatalogApi({}, {}, {}, {}, {}, {}, { search: searchMethod });
        var req = {
            method: 'GET',
            path: '/productOffering',
            apiUrl: '/catalog/productOffering',
            query: {
                'category.id': 'compliance_profile::B,compliance_profile::P'
            }
        };

        catalogApi.checkPermissions(req, function(err) {
            config.searchUrl = previousSearchUrl;
            expect(err).toBeNull();
            expect(searchMethod).toHaveBeenCalledWith(
                undefined,
                'compliance_profile::B,compliance_profile::P',
                {},
                null
            );
            expect(req.apiUrl).toBe('/catalog/productOffering?id=id-1,id-2&limit=2');
            expect(req.query).toEqual({
                id: 'id-1,id-2',
                limit: '2'
            });
            expect(req.searchTotalCount).toBeUndefined();
            done();
        });
    });

    it('should forward sort and paging to external search on GET productOffering requests', function(done) {
        const previousSearchUrl = config.searchUrl;
        config.searchUrl = 'http://search.com';

        const searchMethod = jasmine.createSpy('search').and.returnValue(Promise.resolve({ hits: [
            { id: 'id-1' }
        ] }));

        var catalogApi = getCatalogApi({}, {}, {}, {}, {}, {}, { search: searchMethod });
        var req = {
            method: 'GET',
            path: '/productOffering',
            apiUrl: '/catalog/productOffering',
            query: {
                keyword: 'testkey',
                offset: '6',
                limit: '6',
                sort: 'name'
            }
        };

        catalogApi.checkPermissions(req, function(err) {
            config.searchUrl = previousSearchUrl;
            expect(err).toBeNull();
            expect(searchMethod).toHaveBeenCalledWith(
                'testkey',
                undefined,
                {
                    offset: '6',
                    pageSize: '6',
                    sort: 'name'
                },
                null
            );
            expect(req.apiUrl).toBe('/catalog/productOffering?id=id-1&limit=6');
            expect(req.query).toEqual({
                id: 'id-1',
                limit: '6'
            });
            done();
        });
    });

    it('should forward relatedParty.id to external productOffering search', function(done) {
        const previousSearchUrl = config.searchUrl;
        config.searchUrl = 'http://search.com';

        const searchMethod = jasmine.createSpy('search').and.returnValue(Promise.resolve({ hits: [
            { id: 'id-1' },
            { id: 'id-2' }
        ] }));

        var catalogApi = getCatalogApi({}, {}, {}, {}, {}, {}, { search: searchMethod });
        var req = {
            method: 'GET',
            path: '/productOffering',
            apiUrl: '/catalog/productOffering',
            query: {
                keyword: 'testkey',
                limit: '100',
                'relatedParty.id': 'urn:ngsi-ld:organization:provider'
            }
        };

        catalogApi.checkPermissions(req, function(err) {
            config.searchUrl = previousSearchUrl;
            expect(err).toBeNull();
            expect(searchMethod).toHaveBeenCalledWith(
                'testkey',
                undefined,
                {
                    pageSize: '100'
                },
                'urn:ngsi-ld:organization:provider'
            );
            expect(req.apiUrl).toBe('/catalog/productOffering?id=id-1,id-2&limit=100');
            expect(req.query).toEqual({
                id: 'id-1,id-2',
                limit: '100'
            });
            done();
        });
    });

    it('should not use external productOffering search when only relatedParty.id is provided', function(done) {
        const previousSearchUrl = config.searchUrl;
        config.searchUrl = 'http://search.com';

        const searchMethod = jasmine.createSpy('search').and.returnValue(Promise.resolve({ hits: [] }));

        var catalogApi = getCatalogApi({}, {}, {}, {}, {}, {}, { search: searchMethod });
        var req = {
            method: 'GET',
            path: '/productOffering',
            apiUrl: '/catalog/productOffering?relatedParty.id=urn:ngsi-ld:organization:provider&limit=50',
            query: {
                limit: '50',
                'relatedParty.id': 'urn:ngsi-ld:organization:provider'
            }
        };

        catalogApi.checkPermissions(req, function(err) {
            config.searchUrl = previousSearchUrl;
            expect(err).toBeNull();
            expect(searchMethod).not.toHaveBeenCalled();
            expect(req.apiUrl).toBe('/catalog/productOffering?relatedParty.id=urn:ngsi-ld:organization:provider&limit=50');
            expect(req.query).toEqual({
                limit: '50',
                'relatedParty.id': 'urn:ngsi-ld:organization:provider'
            });
            done();
        });
    });

    it('should not forward blank relatedParty.id to external productOffering search', function(done) {
        const previousSearchUrl = config.searchUrl;
        config.searchUrl = 'http://search.com';

        const searchMethod = jasmine.createSpy('search').and.returnValue(Promise.resolve({ hits: [
            { id: 'id-1' }
        ] }));

        var catalogApi = getCatalogApi({}, {}, {}, {}, {}, {}, { search: searchMethod });
        var req = {
            method: 'GET',
            path: '/productOffering',
            apiUrl: '/catalog/productOffering',
            query: {
                keyword: 'testkey',
                'relatedParty.id': '   '
            }
        };

        catalogApi.checkPermissions(req, function(err) {
            config.searchUrl = previousSearchUrl;
            expect(err).toBeNull();
            expect(searchMethod).toHaveBeenCalledWith('testkey', undefined, {}, null);
            expect(req.apiUrl).toBe('/catalog/productOffering?id=id-1&limit=1');
            done();
        });
    });

    it('should use external search on GET catalog requests with keyword params', function(done) {
        const previousSearchUrl = config.searchUrl;
        config.searchUrl = 'http://search.com';

        const searchCatalogMethod = jasmine.createSpy('searchCatalog').and.returnValue(Promise.resolve({ hits: [
            { id: 'catalog-1' },
            { id: 'catalog-2' }
        ], total: 9 }));

        var catalogApi = getCatalogApi({}, {}, {}, {}, {}, {}, { searchCatalog: searchCatalogMethod });
        var req = {
            method: 'GET',
            path: '/catalog/catalog',
            apiUrl: '/catalog/catalog',
            query: {
                keyword: 'testkey',
                offset: '12',
                limit: '6',
                lifecycleStatus: 'Launched'
            }
        };

        catalogApi.checkPermissions(req, function(err) {
            config.searchUrl = previousSearchUrl;
            expect(err).toBeNull();
            expect(searchCatalogMethod).toHaveBeenCalledWith(
                'testkey',
                {
                    offset: '12',
                    pageSize: '6'
                }
            );
            expect(req.apiUrl).toBe('/catalog/catalog?id=catalog-1,catalog-2&limit=6');
            expect(req.query).toEqual({
                id: 'catalog-1,catalog-2',
                limit: '6'
            });
            expect(req.searchTotalCount).toBe(9);
            expect(catalogApi.getFilteredPaginationConfig(req)).toBeNull();
            done();
        });
    });

    it('should use an ID filter for a single catalog search result', function(done) {
        const previousSearchUrl = config.searchUrl;
        config.searchUrl = 'http://search.com';

        const searchCatalogMethod = jasmine.createSpy('searchCatalog').and.returnValue(Promise.resolve({ hits: [
            { id: 'urn:ngsi-ld:catalog:catalog-1' }
        ] }));
        const catalogApi = getCatalogApi({}, {}, {}, {}, {}, {}, { searchCatalog: searchCatalogMethod });
        const req = {
            method: 'GET',
            path: '/catalog/catalog',
            apiUrl: '/catalog/catalog',
            query: { keyword: 'testkey' }
        };

        catalogApi.checkPermissions(req, function(err) {
            config.searchUrl = previousSearchUrl;
            expect(err).toBeNull();
            expect(req.apiUrl).toBe('/catalog/catalog?id=urn:ngsi-ld:catalog:catalog-1&limit=1');
            expect(req.query).toEqual({
                id: 'urn:ngsi-ld:catalog:catalog-1',
                limit: '1'
            });
            done();
        });
    });

    it('should preserve paging and use an empty search ID for empty product offering searches', function(done) {
        const previousSearchUrl = config.searchUrl;
        config.searchUrl = 'http://search.com';

        const searchMethod = jasmine.createSpy('search').and.returnValue(Promise.resolve({ hits: [] }));
        const catalogApi = getCatalogApi({}, {}, {}, {}, {}, {}, { search: searchMethod });
        const req = {
            method: 'GET',
            path: '/productOffering',
            apiUrl: '/catalog/productOffering',
            query: { keyword: 'testkey', offset: '24', limit: '12' }
        };

        catalogApi.checkPermissions(req, function(err) {
            config.searchUrl = previousSearchUrl;
            expect(err).toBeNull();
            expect(searchMethod).toHaveBeenCalledWith('testkey', undefined, {
                offset: '24', pageSize: '12'
            }, null);
            expect(req.apiUrl).toBe('/catalog/productOffering?id=urn:ngsi-ld:search:no-results&limit=12');
            expect(req.query).toEqual({ id: 'urn:ngsi-ld:search:no-results', limit: '12' });
            done();
        });
    });

    it('should rewrite GET catalog keyword searches to an empty search ID when there are no search results', function(done) {
        const previousSearchUrl = config.searchUrl;
        config.searchUrl = 'http://search.com';

        const searchCatalogMethod = jasmine.createSpy('searchCatalog').and.returnValue(Promise.resolve({ hits: [] }));

        var catalogApi = getCatalogApi({}, {}, {}, {}, {}, {}, { searchCatalog: searchCatalogMethod });
        var req = {
            method: 'GET',
            path: '/catalog/catalog',
            apiUrl: '/catalog/catalog',
            query: {
                keyword: 'testkey'
            }
        };

        catalogApi.checkPermissions(req, function(err) {
            config.searchUrl = previousSearchUrl;
            expect(err).toBeNull();
            expect(searchCatalogMethod).toHaveBeenCalledWith('testkey', {});
            expect(req.apiUrl).toBe('/catalog/catalog?id=urn:ngsi-ld:search:no-results');
            expect(req.query).toEqual({
                id: 'urn:ngsi-ld:search:no-results'
            });
            done();
        });
    });

    const catalogGetUtils = {
        getAPIURL: function(appSsl, host, port, path) {
            return (appSsl ? 'https' : 'http') + '://' + host + ':' + port + path;
        }
    };

    it('should rewrite GET catalog productOffering requests using the catalog categories', function(done) {
        const catalogApi = getCatalogApi({}, {}, catalogGetUtils);

        nock(SERVER)
            .get('/api/catalog/catalog-1')
            .reply(200, {
                category: [{ id: 'cat-1' }, { id: 'cat-2' }]
            });

        const req = {
            method: 'GET',
            path: '/catalog/catalog/catalog-1/productOffering',
            apiUrl: '/catalog/catalog/catalog-1/productOffering',
            query: {}
        };

        catalogApi.checkPermissions(req, function(err) {
            expect(err).toBeNull();
            expect(req.apiUrl).toBe('/catalog/productOffering?category=cat-1,cat-2');
            done();
        });
    });

    it('should intersect existing category filters when rewriting GET catalog productOffering requests', function(done) {
        const catalogApi = getCatalogApi({}, {}, catalogGetUtils);

        nock(SERVER)
            .get('/api/catalog/catalog-1')
            .reply(200, {
                category: [{ id: 'cat-1' }, { id: 'cat-2' }]
            });

        const req = {
            method: 'GET',
            path: '/catalog/catalog/catalog-1/productOffering',
            apiUrl: '/catalog/catalog/catalog-1/productOffering?category=cat-1,cat-3&sort=name',
            query: {
                category: 'cat-1,cat-3',
                sort: 'name'
            }
        };

        catalogApi.checkPermissions(req, function(err) {
            expect(err).toBeNull();
            expect(req.apiUrl).toBe('/catalog/productOffering?category=cat-1&sort=name');
            done();
        });
    });

    it('should preserve external search rewrites when adding catalog category filters', function(done) {
        const previousSearchUrl = config.searchUrl;
        config.searchUrl = 'http://search.com';

        const searchMethod = jasmine.createSpy('search').and.returnValue(Promise.resolve({ hits: [
            { id: 'id-1' }
        ] }));

        const catalogApi = getCatalogApi({}, {}, catalogGetUtils, {}, {}, {}, { search: searchMethod });

        nock(SERVER)
            .get('/api/catalog/catalog-1')
            .reply(200, {
                category: [{ id: 'cat-1' }]
            });

        const req = {
            method: 'GET',
            path: '/catalog/catalog/catalog-1/productOffering',
            apiUrl: '/catalog/catalog/catalog-1/productOffering',
            query: {
                keyword: 'testkey'
            }
        };

        catalogApi.checkPermissions(req, function(err) {
            config.searchUrl = previousSearchUrl;
            expect(err).toBeNull();
            expect(searchMethod).toHaveBeenCalledWith('testkey', undefined, {}, null);
            expect(req.apiUrl).toBe('/catalog/productOffering?id=id-1&limit=1&category=cat-1');
            done();
        });
    });

    it('should enable filtered pagination for launched catalog list requests without related party filters', function(done) {
        const catalogApi = getCatalogApi({}, {}, catalogGetUtils);
        const req = {
            method: 'GET',
            path: '/catalog/catalog',
            apiUrl: '/catalog/catalog?lifecycleStatus=Launched&limit=2',
            query: {
                lifecycleStatus: 'Launched',
                limit: '2'
            }
        };

        const paginationConfig = catalogApi.getFilteredPaginationConfig(req);

        expect(paginationConfig).not.toBeNull();

        nock(SERVER)
            .get('/api/productOffering')
            .query({
                category: 'cat-1,cat-2',
                lifecycleStatus: 'Launched',
                limit: '1'
            })
            .reply(200, [{ id: 'offering-1' }]);

        paginationConfig.predicate({
            id: 'catalog-1',
            category: [{ id: 'cat-1' }, { id: 'cat-2' }]
        }).then((result) => {
            expect(result).toBe(true);
            done();
        }).catch(done.fail);
    });

    it('should reject catalogs without offers in launched catalog filtered pagination', function(done) {
        const catalogApi = getCatalogApi({}, {}, catalogGetUtils);
        const req = {
            method: 'GET',
            path: '/catalog/catalog',
            apiUrl: '/catalog/catalog?lifecycleStatus=Launched&limit=2',
            query: {
                lifecycleStatus: 'Launched',
                limit: '2'
            }
        };

        const paginationConfig = catalogApi.getFilteredPaginationConfig(req);

        expect(paginationConfig).not.toBeNull();

        nock(SERVER)
            .get('/api/productOffering')
            .query({
                category: 'cat-1',
                lifecycleStatus: 'Launched',
                limit: '1'
            })
            .reply(200, []);

        paginationConfig.predicate({
            id: 'catalog-1',
            category: [{ id: 'cat-1' }]
        }).then((result) => {
            expect(result).toBe(false);
            done();
        }).catch(done.fail);
    });

    it('should not enable filtered pagination for launched catalog list requests with related party filters', function() {
        const catalogApi = getCatalogApi({}, {}, catalogGetUtils);
        const req = {
            method: 'GET',
            path: '/catalog/catalog',
            apiUrl: '/catalog/catalog?lifecycleStatus=Launched&relatedParty.id=party-1&limit=2',
            query: {
                lifecycleStatus: 'Launched',
                'relatedParty.id': 'party-1',
                limit: '2'
            }
        };

        expect(catalogApi.getFilteredPaginationConfig(req)).toBeNull();
    });

    it('should not enable filtered pagination for catalog list requests that do not only query launched status', function() {
        const catalogApi = getCatalogApi({}, {}, catalogGetUtils);
        const req = {
            method: 'GET',
            path: '/catalog/catalog',
            apiUrl: '/catalog/catalog?lifecycleStatus=Active&limit=2',
            query: {
                lifecycleStatus: 'Active',
                limit: '2'
            }
        };

        expect(catalogApi.getFilteredPaginationConfig(req)).toBeNull();
    });

    /// ///////////////////////////////////////////////////////////////////////////////////////////
    /// /////////////////////////////////// NOT AUTHENTICATED /////////////////////////////////////
    /// ///////////////////////////////////////////////////////////////////////////////////////////

    var validateLoggedError = function(req, callback) {
        callback({
            status: 401,
            message: NEED_AUTHENTICATION
        });
    };

    var testNotLoggedIn = function(method, done) {
        var utils = {
            validateLoggedIn: validateLoggedError
        };

        var catalogApi = getCatalogApi({}, {}, utils);
        var path = '/catalog/product/1';

        // Call the method
        var req = {
            method: method,
            apiUrl: path
        };

        catalogApi.checkPermissions(req, function(err) {
            expect(err).not.toBe(null);
            expect(err.status).toBe(401);
            expect(err.message).toBe(NEED_AUTHENTICATION);

            done();
        });
    };

    it('should reject not authenticated POST requests', function(done) {
        testNotLoggedIn('POST', done);
    });

    it('should reject not authenticated PATCH requests', function(done) {
        testNotLoggedIn('PATCH', done);
    });

    it('should reject not authenticated DELETE requests', function(done) {
        testNotLoggedIn('DELETE', done);
    });

    it('should reject PUT requests', function(done) {
        var catalogApi = getCatalogApi({}, {}, {});
        var path = '/catalog/product/1';

        // Call the method
        var req = {
            method: 'PUT',
            apiUrl: path
        };

        catalogApi.checkPermissions(req, function(err) {
            expect(err).not.toBe(null);
            expect(err.status).toBe(405);
            expect(err.message).toBe(INVALID_METHOD_PUT);

            done();
        });
    });

    /// ///////////////////////////////////////////////////////////////////////////////////////////
    /// //////////////////////////////////////// CREATE ///////////////////////////////////////////
    /// ///////////////////////////////////////////////////////////////////////////////////////////

    var validateLoggedOk = function(req, callback) {
        callback();
    };

    var isOwnerFalse = function(userInfo, info) {
        return false;
    };

    var isOwnerTrue = function(userInfo, info) {
        return true;
    };

    var SERVER =
        (config.endpoints.catalog.appSsl ? 'https' : 'http') +
        '://' +
        config.endpoints.catalog.host +
        ':' +
        config.endpoints.catalog.port;

    var mockBundles = function(bundles) {
        var productPath = '/api/productSpecification/';

        // Mock bundles
        var body = {
            name: 'test',
            validFor: {
                startDateTime: '2019-06-10'
            },
            isBundle: true,
            bundledProductSpecification: []
        };

        for (var i = 0; i < bundles.length; i++) {
            if (bundles[i].id) {
                body.bundledProductSpecification.push({
                    href: SERVER + productPath + bundles[i].id,
                    id: bundles[i].id
                });

                if (bundles[i].body) {
                    nock(SERVER)
                        .get(productPath + bundles[i].id)
                        .reply(bundles[i].status, bundles[i].body);
                }
            } else {
                body.bundledProductSpecification.push({});
            }
        }

        return body;
    };

    var testCreateBasic = function(
        user,
        body,
        roles,
        error,
        expectedStatus,
        expectedErr,
        isSeller,
        sellerChecked,
        owner,
        done
    ) {
        var checkRoleMethod = jasmine.createSpy();
        checkRoleMethod.and.returnValue(isSeller);

        var tmfUtils = {
            isOwner: owner ? isOwnerTrue : isOwnerFalse,
            isValidStatusTransition: function(firstSt, nextSt) {
                return true;
            }
        };

        var utils = {
            validateLoggedIn: validateLoggedOk,
            hasRole: checkRoleMethod
        };

        var catalogApi = getCatalogApi({}, tmfUtils, utils);

        var req = {
            apiUrl: '/catalog/a/b',
            method: 'POST',
            body: body,
            user: {
                id: user,
                roles: roles
            }
        };

        catalogApi.checkPermissions(req, function(err) {
            if (sellerChecked) {
                expect(checkRoleMethod).toHaveBeenCalledWith(req.user, config.roles.seller);
            }

            expect(checkRoleMethod.calls.count()).toBe(sellerChecked ? 1 : 0);

            if (!error) {
                expect(err).toBe(null);
            } else {
                expect(err.status).toBe(expectedStatus);
                expect(err.message).toBe(expectedErr);
            }

            done();
        });
    };

    var basicBody = {
        validFor: {
            startDateTime: '2016-07-12T10:56:00'
        }
    };

    it('should reject creation requests with invalid JSON', function(done) {
        testCreateBasic('test', '{', [], true, 400, INVALID_JSON, true, false, true, done);
    });

    it('should reject creation requests when user has not the seller role', function(done) {
        testCreateBasic(
            'test',
            JSON.stringify(basicBody),
            [],
            true,
            403,
            'You are not authorized to create resources',
            false,
            true,
            false,
            done
        );
    });

    it('should allow to create resources when user is seller', function(done) {
        var user = 'test';
        var resource = {
            relatedParty: [{ id: user, role: 'SelLer' }],
            validFor: basicBody.validFor
        };

        // Error parameters are not required when the resource can be created
        testCreateBasic(
            user,
            JSON.stringify(resource),
            [{ name: config.roles.seller }],
            false,
            null,
            null,
            true,
            true,
            true,
            done
        );
    });

    describe('Offering creation', function() {
        // Basic properties
        var userName = 'test';
        var catalogPath = '/api/catalog/7';
        var offeringPath = '/catalog/catalog/7/productOffering';
        var protocol = config.endpoints.catalog.appSsl ? 'https' : 'http';
        var serverUrl = protocol + '://' + config.endpoints.catalog.host + ':' + config.endpoints.catalog.port;
        var productPath = '/api/productSpecification/7';
        var categoryPath = '/api/category';

        var user = {
            partyId: userName,
            roles: [{ name: config.roles.seller }]
        };

        var basicBody = {
            name: 'test',
            productSpecification: {
                // the server will be avoided by the SW
                // The catalog server will be used instead
                id: 7
            },
            serviceCandidate: {
                id: 'productClass'
            },
            validFor: {
                startDateTime: '2016-05-01'
            }
        };

        var productRequestInfoActive = {
            requestStatus: 200,
            role: 'Seller',
            lifecycleStatus: 'active'
        };

        var catalogRequestInfoLaunched = {
            requestStatus: 200,
            lifecycleStatus: 'launched'
        };

        var mockCatalogAPI = function(body, requestInfo, storeError, rssResp, cloned, vNameF, vDescrF) {
            // Mocks
            var checkRoleMethod = jasmine.createSpy();
            checkRoleMethod.and.returnValue(true);

            var tmfUtils = {
                isOwner: requestInfo.role.toLowerCase() === 'seller' ? isOwnerTrue : isOwnerFalse,
                validateNameField: vNameF ? ()=> vNameF : ()=> null,
                validateDescriptionField: vDescrF ? ()=> vDescrF : ()=> null,
                isValidStatusTransition: function(firstSt, nextSt) {
                    return true;
                }
            };

            var utils = {
                validateLoggedIn: validateLoggedOk,
                hasRole: checkRoleMethod
            };

            var storeClient ={
                storeClient: {
                    validateOffering: (!cloned)?function(offeringInfo, userInfo, callback) {
                        const expectedBody = { ...body, category: [ { id: 'urn:test_category' } ] }

                        expect(offeringInfo).toEqual(expectedBody);
                        expect(userInfo).toEqual(user);
                        
                        callback(storeError);
                    } : cloned
                }
            };
            
            if (!rssResp) {
                rssResp = {
                    provider: null,
                    modelErr: null,
                    modelBody: {
                        body: JSON.stringify([{}])
                    }
                };
            }
            
            var rssClient = {
                rssClient: {
                    createProvider: function(userInfo, callback) {
                        expect(userInfo).toEqual(user);
                        callback(rssResp.provider);
                    },
                    retrieveRSModel: function(userInfo, productClass, callback) {
                        expect(userInfo).toEqual(user);
                        callback(rssResp.modelErr, rssResp.modelBody);
                    }
                }
            };

            return getCatalogApi(storeClient, tmfUtils, utils, rssClient);
        };

        var mockCatalogService = function(catalogRequestInfo, defaultErrorMessage) {
            // The mock server that will handle the request when the catalog is requested
            var bodyGetCatalogOk = { lifecycleStatus: catalogRequestInfo.lifecycleStatus, category:[{id: 'urn:test_category'}] };
            var bodyGetCatalog = catalogRequestInfo.requestStatus === 200 ? bodyGetCatalogOk : defaultErrorMessage;

            nock(serverUrl)
                .get(catalogPath)
                .times(2)
                .reply(catalogRequestInfo.requestStatus, bodyGetCatalog);
        };

        var executeCheckPermissionsTest = function(body, catalogApi, errorStatus, errorMsg, done) {
            var req = {
                method: 'POST',
                apiUrl: offeringPath,
                user: user,
                body: JSON.stringify(body),
                headers: {}
            };

            catalogApi.checkPermissions(req, function(err) {
                if (errorStatus && errorMsg) {
                    expect(err).not.toBe(null);
                    expect(err.status).toBe(errorStatus);
                    expect(err.message).toBe(errorMsg);
                } else {
                    expect(err).toBe(null);
                }

                done();
            });
        };

        var testCreateOffering = function(
            productRequestInfo,
            catalogRequestInfo,
            categoriesRequestInfo,
            storeError,
            errorStatus,
            errorMsg,
            rssResp,
            body,
            cloned,
            done,
            vNameF,
            vDescrF
        ) {
            var defaultErrorMessage = 'Internal Server Error';
            var catalogApi = mockCatalogAPI(body, productRequestInfo, storeError, rssResp, cloned, vNameF, vDescrF);

            // The mock server that will handle the request when the product is requested
            var bodyGetProductOk = {
                relatedParty: [{ id: userName, role: productRequestInfo.role }],
                lifecycleStatus: productRequestInfo.lifecycleStatus
            };
            var bodyGetProduct = productRequestInfo.requestStatus === 200 ? bodyGetProductOk : defaultErrorMessage;

            if (body.category) {
                const categories = body.category;

                for (let i = 0; i < categories.length; i++) {
                    nock(serverUrl)
                        .get(categoryPath + '/' + categories[i].id)
                        .reply(categoriesRequestInfo[categories[i].id].requestStatus, {});
                }
            }

            nock(serverUrl)
                .get(productPath)
                .reply(productRequestInfo.requestStatus, bodyGetProduct);

            mockCatalogService(catalogRequestInfo, defaultErrorMessage);

            // Call the method
            executeCheckPermissionsTest(body, catalogApi, errorStatus, errorMsg, done);
        };

        it('should return launch errors when creating an offering directly as Launched', function(done) {
            const body = { ...basicBody, lifecycleStatus: 'Launched' };
            const catalogApi = mockCatalogAPI(body, productRequestInfoActive);
            nock(serverUrl).get(productPath).reply(200, { id: 7 });

            const originalFlag = config.launchValidationEnabled;
            config.launchValidationEnabled = true;
            catalogApi.checkPermissions({ method: 'POST', apiUrl: offeringPath, user, headers: {}, body: JSON.stringify(body) }, (err) => {
                config.launchValidationEnabled = originalFlag;
                expect(err).toEqual({
                    status: 403,
                    message: 'The product offering does not meet the requirements to be launched',
                    launchErrors: ['missingProfilePicture', 'missingComplianceCredential', 'missingSellerOrganization']
                });
                done();
            });
        });

        it('should allow to create an offering with an owned product', function(done) {
            testCreateOffering(
                productRequestInfoActive,
                catalogRequestInfoLaunched,
                null,
                null,
                null,
                null,
                null,
                basicBody,
                null,
                done
            );
        });

        it('should not allow to create an offering if name validator fails', function(done) {
            const offeringBody = {
                name: '',
            }
            testCreateOffering(
                productRequestInfoActive,
                catalogRequestInfoLaunched,
                null,
                null,
                422,
                'error',
                null,
                offeringBody,
                null,
                done,
                'error',
                null
            );
        });

        it('should not allow to create an offering if description validator fails', function(done) {
            const offeringBody = {
                name: 'test',
                description:'a'.repeat(100001)
            }
            testCreateOffering(
                productRequestInfoActive,
                catalogRequestInfoLaunched,
                null,
                null,
                422,
                'descr error',
                null,
                offeringBody,
                null,
                done,
                null,
                'descr error'
            );
        });

        it('should not allow to create an offering when store validation fails', function(done) {
            var storeResponse = {
                status: 400,
                message: 'Invalid pricing'
            };

            testCreateOffering(
                productRequestInfoActive,
                catalogRequestInfoLaunched,
                null,
                storeResponse,
                storeResponse.status,
                storeResponse.message,
                null,
                basicBody,
                null,
                done
            );
        });

        it('should not allow to create an offering with a non owned product', function(done) {
            const productRequestInfo = {
                requestStatus: 200,
                role: 'buyer',
                lifecycleStatus: 'active'
            };

            const catalogRequestInfo = {
                requestStatus: 200,
                lifecycleStatus: 'active'
            };

            testCreateOffering(
                productRequestInfo,
                catalogRequestInfo,
                null,
                null,
                403,
                CREATE_OFFERING_FOR_NON_OWNED_PRODUCT,
                null,
                basicBody,
                null,
                done
            );
        });

        it('should not allow to create an offering in a retired catalogue', function(done) {
            var catalogRequestInfo = {
                requestStatus: 200,
                lifecycleStatus: 'retired'
            };

            testCreateOffering(
                productRequestInfoActive,
                catalogRequestInfo,
                null,
                null,
                400,
                'Offerings can only be created in a ' + 'catalog that is active or launched',
                null,
                basicBody,
                null,
                done
            );
        });

        it('should not allow to create an offering for a retired product', function(done) {
            var productRequestInfo = {
                requestStatus: 200,
                role: 'Seller',
                lifecycleStatus: 'retired'
            };

            var catalogRequestInfo = {
                requestStatus: 200,
                lifecycleStatus: 'active'
            };

            testCreateOffering(
                productRequestInfo,
                catalogRequestInfo,
                null,
                null,
                400,
                'Offerings can only be attached to ' + 'active or launched products',
                null,
                basicBody,
                null,
                done
            );
        });

        it('should not allow to create an offering when product cannot be retrieved', function(done) {
            var productRequestInfo = {
                requestStatus: 500,
                role: 'Seller',
                lifeCycleStatus: 'active'
            };

            var catalogRequestInfo = {
                requestStatus: 200,
                lifecycleStatus: 'active'
            };

            testCreateOffering(
                productRequestInfo,
                catalogRequestInfo,
                null,
                null,
                422,
                INVALID_PRODUCT,
                null,
                basicBody,
                null,
                done
            );
        });

        it('should not allow to create an offering when the attached catalog cannot be retrieved', function(done) {
            var catalogRequestInfo = {
                requestStatus: 500,
                lifecycleStatus: 'active'
            };

            // isOwner does not matter when productRequestFails is set to true
            testCreateOffering(
                productRequestInfoActive,
                catalogRequestInfo,
                null,
                null,
                500,
                'The catalog attached to the offering ' + 'cannot be read',
                null,
                basicBody,
                null,
                done
            );
        });

        it('should not allow to create an offering when the productSpecification field has not been provided', function(done) {
            testCreateOffering(
                productRequestInfoActive,
                catalogRequestInfoLaunched,
                null,
                null,
                422,
                MISSING_PRODUCT_SPEC,
                null,
                {name: 'test'},
                null,
                done
            );
        });

        it('should not allow to create an offering when a bundled offering is provided and not a bundle', function(done) {
            var offeringBody = {
                name: 'test',
                productSpecification: {
                    href: 'http://product.com'
                },
                bundledProductOffering: [{}]
            };
            testCreateOffering(
                productRequestInfoActive,
                catalogRequestInfoLaunched,
                null,
                null,
                422,
                BUNDLED_OFFERING_NOT_BUNDLE,
                null,
                offeringBody,
                null,
                done
            );
        });


        it('should filter repeated categories in offerings categories', function(done) {
            var categoryId1 = '7';
            var categoryId2 = '8';
            var baseHref = 'http://example' + categoryPath + '/';

            var offeringBody = {
                name: 'test',
                category: [
                    {
                        id: categoryId1,
                        href: baseHref + categoryId1
                    },
                    {
                        id: categoryId2,
                        href: baseHref + categoryId2
                    },
                    {
                        id: categoryId1,
                        href: baseHref + categoryId1
                    },
                    {
                        id: categoryId2,
                        href: baseHref + categoryId2
                    }
                ],
                productSpecification: {
                    id:7	
                },
                validFor: {
                    startDateTime: '2016-05-01'
                }
            };

            var categoriesRequestInfo = {};
            categoriesRequestInfo[categoryId1] = { requestStatus: 200 };
            categoriesRequestInfo[categoryId2] = { requestStatus: 200 };

            testCreateOffering(
                productRequestInfoActive,
                catalogRequestInfoLaunched,
                categoriesRequestInfo,
                null,
                null,
                null,
                null,
                offeringBody,
                function(offeringInfo, userInfo, callback) {
                        expect(offeringInfo.category.length).toEqual(3);
                        expect(offeringInfo.category[0].id).not.toEqual(offeringInfo.category[1])
                        
                        callback(null);
                    },
                done
            );
        });

        // it('should not allow to create an offering when at least one offering category is not a valid category', function(done) {
        // 	var categoryId1 = '7';
        // 	var categoryId2 = '8';
        // 	var baseHref = 'http://example' + categoryPath + '/';

        // 	var offeringBody = {
        // 		category: [
        // 			{
        // 				id: categoryId1,
        // 				href: baseHref + categoryId1
        // 			},
        // 			{
        // 				id: categoryId2,
        // 				href: baseHref + categoryId2
        // 			}
        // 		]
        // 	};

        // 	var categoriesRequestInfo = {};
        // 	categoriesRequestInfo[categoryId1] = { requestStatus: 200 };
        // 	categoriesRequestInfo[categoryId2] = { requestStatus: 404 };

        // 	var errorMsg = INVALID_CATEGORY_ID + categoryId2;

        // 	testCreateOffering(
        // 		productRequestInfoActive,
        // 		catalogRequestInfoLaunched,
        // 		categoriesRequestInfo,
        // 		null,
        // 		400,
        // 		errorMsg,
        // 		null,
        // 		offeringBody,
        // 		done
        // 	);
        // });

        var testCreateOfferingBundle = function(
            offeringRequestInfo,
            catalogRequestInfo,
            storeError,
            body,
            errorStatus,
            errorMsg,
            done
        ) {
            var defaultErrorMessage = 'Internal Server Error';

            // Mock date
            var fakeDate = function() {
                this.toISOString = function() {
                    return '2016-05-01';
                };
            };

            
            var expBody = deepcopy(body);
            expBody.validFor = {
                startDateTime: '2016-05-01'
            };
            
            var catalogApi = mockCatalogAPI(expBody, offeringRequestInfo, storeError, null);
            
            spyOn(global, 'Date').and.callFake(function() {
                return new fakeDate();
            });

            var productSpecificationOk = {
                relatedParty: [{ id: userName, role: offeringRequestInfo.role }]
            };

            var bodyGetProduct =
                offeringRequestInfo.productRequestStatus === 200 ? productSpecificationOk : defaultErrorMessage;

            for (var i = 0; i < offeringRequestInfo.hrefs.length; i++) {
                // The mock server that will handle the request when the product is requested
                var bodyGetOfferingOk = {
                    isBundle: offeringRequestInfo.isBundle,
                    lifecycleStatus: offeringRequestInfo.lifecycleStatus,
                    productSpecification: {
                        id: (() => {
                            const array =offeringRequestInfo.products[i].split('/')
                            return array[array.length-1]
                        })(),
                        href: offeringRequestInfo.products[i]
                    }
                };
                var bodyGetOffering =
                    offeringRequestInfo.requestStatus === 200 ? bodyGetOfferingOk : defaultErrorMessage;

                nock(serverUrl)
                    .get(`/api/productSpecification/${offeringRequestInfo.products[i]}`)
                    .reply(offeringRequestInfo.productRequestStatus, bodyGetProduct);

                nock(serverUrl)
                    .get(`/api/productOffering/${offeringRequestInfo.hrefs[i]}`)
                    .reply(offeringRequestInfo.requestStatus, bodyGetOffering);
            }

            mockCatalogService(catalogRequestInfo, defaultErrorMessage);
            // Call the method
            executeCheckPermissionsTest(body, catalogApi, errorStatus, errorMsg, done);
        };

        const offering1 = 'urn:offering:1';
        const offering2 = 'urn:offering:2';
        const product1 = 'urn:product-spec:20';
        const product2 = 'urn:product-spec:21';

        it('should allow to create an offering bundle', (done) => {
            var body = {
                name: 'test',
                isBundle: true,
                bundledProductOffering: [
                    {
                        id: offering1,
                        href: offering1
                    },
                    {
                        id: offering2,
                        href: offering2
                    }
                ],
                serviceCandidate: { id: 'defaultRevenue', name: 'Revenue Sharing Service' }
            };

            var offeringRequestInfo = {
                role: 'Seller',
                isBundle: false,
                lifecycleStatus: 'active',
                hrefs: [offering1, offering2],
                products: [product1, product2],
                requestStatus: 200,
                productRequestStatus: 200
            };
            testCreateOfferingBundle(offeringRequestInfo, catalogRequestInfoLaunched, null, body, null, null, done);
        });

        it('should not allow to create an offering bundle with a productSpecification', function(done) {
            var body = {
                name: 'test',
                isBundle: true,
                productSpecification: {
                    id: '1'
                }
            };

            var offeringRequestInfo = {
                role: 'Seller',
                isBundle: false,
                lifecycleStatus: 'active',
                hrefs: [],
                products: [],
                requestStatus: 200,
                productRequestStatus: 200
            };

            testCreateOfferingBundle(
                offeringRequestInfo,
                catalogRequestInfoLaunched,
                null,
                body,
                422,
                INVALID_BUNDLE_WITH_PRODUCT,
                done
            );
        });

        it('should not allow to create an offering bundle when less than 2 bundled offerings has been provided', function(done) {
            var body = {
                name: 'test',
                isBundle: true
            };

            var offeringRequestInfo = {
                role: 'Seller',
                isBundle: false,
                lifecycleStatus: 'active',
                hrefs: [],
                products: [],
                requestStatus: 200,
                productRequestStatus: 200
            };

            testCreateOfferingBundle(
                offeringRequestInfo,
                catalogRequestInfoLaunched,
                null,
                body,
                422,
                INVALID_BUNDLE_MISSING_OFF,
                done
            );
        });

        it('should not allow to create an offering bundle when there is missing an href in the bundled offering info', function(done) {
            var body = {
                name: 'test',
                isBundle: true,
                bundledProductOffering: [
                    {},
                    {}
                ]
            };

            var offeringRequestInfo = {
                role: 'Seller',
                isBundle: false,
                lifecycleStatus: 'active',
                hrefs: [],
                products: [],
                requestStatus: 200,
                productRequestStatus: 200
            };

            testCreateOfferingBundle(
                offeringRequestInfo,
                catalogRequestInfoLaunched,
                null,
                body,
                422,
                INVALID_BUNDLE_MISSING_OFF_HREF,
                done
            );
        });

        it('should not allow to create an offering bundle when a bundled offering cannot be accessed', (done) => {
            const body = {
                name: 'test',
                isBundle: true,
                bundledProductOffering: [
                    {
                        id: offering1,
                        href: offering1
                    },
                    {
                        id: offering2,
                        href: offering2
                    }
                ]
            };

            const offeringRequestInfo = {
                role: 'Seller',
                isBundle: false,
                lifecycleStatus: 'active',
                hrefs: [offering1, offering2],
                products: [product1, product2],
                requestStatus: 500,
                productRequestStatus: 200
            };
            testCreateOfferingBundle(
                offeringRequestInfo,
                catalogRequestInfoLaunched,
                null,
                body,
                422,
                OFF_BUNDLE_FAILED_TO_RETRIEVE,
                done
            );
        });

        it('should not allow to create an offering bundle when a bundled offering is also a bundle', function(done) {
            const body = {
                name: 'test',
                isBundle: true,
                bundledProductOffering: [
                    {
                        id: offering1,
                        href: offering1
                    },
                    {
                        id: offering2,
                        href: offering2
                    }
                ]
            };

            const offeringRequestInfo = {
                role: 'Seller',
                isBundle: true,
                lifecycleStatus: 'active',
                hrefs: [offering1, offering2],
                products: [product1, product2],
                requestStatus: 200,
                productRequestStatus: 200
            };
            testCreateOfferingBundle(
                offeringRequestInfo,
                catalogRequestInfoLaunched,
                null,
                body,
                422,
                OFF_BUNDLE_IN_BUNDLE,
                done
            );
        });

        it('should not allow to create a bundle with a non owned offering', function(done) {
            const body = {
                name: 'test',
                isBundle: true,
                bundledProductOffering: [
                    {
                        id: offering1,
                        href: offering1
                    },
                    {
                        id: offering2,
                        href: offering2
                    }
                ]
            };

            const offeringRequestInfo = {
                role: 'buyer',
                isBundle: false,
                lifecycleStatus: 'active',
                hrefs: [offering1, offering2],
                products: [product1, product2],
                requestStatus: 200,
                productRequestStatus: 200
            };
            testCreateOfferingBundle(
                offeringRequestInfo,
                catalogRequestInfoLaunched,
                null,
                body,
                403,
                UNAUTHORIZED_OFF_BUNDLE,
                done
            );
        });

        it('should not allow to create a bundle when bundled offering product cannot be accessed', function(done) {
            const body = {
                name: 'test',
                isBundle: true,
                bundledProductOffering: [
                    {
                        id: offering1,
                        href: offering1
                    },
                    {
                        id: offering2,
                        href: offering2
                    }
                ]
            };

            const offeringRequestInfo = {
                role: 'Seller',
                isBundle: false,
                lifecycleStatus: 'active',
                hrefs: [offering1, offering2],
                products: [product1, product2],
                requestStatus: 200,
                productRequestStatus: 500
            };
            testCreateOfferingBundle(
                offeringRequestInfo,
                catalogRequestInfoLaunched,
                null,
                body,
                403,
                UNAUTHORIZED_OFF_BUNDLE,
                done
            );
        });
    });

    describe('Create product', function() {
        var mockCatalogAPI = function(isOwner, storeValidator, vNameF, vDescrF) {
            var checkRoleMethod = jasmine.createSpy();
            checkRoleMethod.and.returnValue(true);

            // Store Client
            var storeClient = {
                storeClient: {
                    validateProduct: storeValidator
                }
            };

            var tmfUtils = {
                isOwner: isOwner,
                validateNameField: vNameF ? ()=> vNameF : ()=> null,
                validateDescriptionField: vDescrF ? ()=> vDescrF : ()=> null,
                isValidStatusTransition: function(firstSt, nextSt) {
                    return true;
                }
            };

            var utils = {
                validateLoggedIn: validateLoggedOk,
                hasRole: checkRoleMethod
            };

            return getCatalogApi(storeClient, tmfUtils, utils);
        };

        var buildProductRequest = function(body) {
            // Basic properties
            var offeringPath = '/catalog/productSpecification/';

            return {
                method: 'POST',
                apiUrl: offeringPath,
                user: {
                    id: 'test',
                    roles: [{ name: config.roles.seller }]
                },
                body: JSON.stringify(body)
            };
        };

        var checkProductCreationResult = function(catalogApi, req, errorStatus, errorMsg, done) {
            catalogApi.checkPermissions(req, function(err) {
                if (!errorStatus && !errorMsg) {
                    expect(err).toBe(null);
                } else {
                    expect(err.status).toBe(errorStatus);
                    expect(err.message).toBe(errorMsg);
                }

                done();
            });
        };

        var testCreateProduct = function(storeValidator, errorStatus, errorMsg, owner, vName, vDescr, done) {
            var catalogApi = mockCatalogAPI(owner ? isOwnerTrue : isOwnerFalse, storeValidator, vName, vDescr);

            var role = 'Seller';
            var body = {name: '',description: 'test', relatedParty: [{ id: 'test', role: role }], validFor: { startDateTime: '2010-04-12' } };
            var req = buildProductRequest(body);

            checkProductCreationResult(catalogApi, req, errorStatus, errorMsg, done);
        };

        var storeValidatorOk = function(body, user, callback) {
            callback();
        };

        it('should allow to create owned products', function(done) {
            testCreateProduct(storeValidatorOk, null, null, true, null, null, done);
        });

        it('should allow supported profile pictures and non-image attachments', function(done) {
            const catalogApi = mockCatalogAPI(isOwnerTrue, storeValidatorOk);
            const body = {
                name: 'Product with attachments',
                description: 'test',
                isBundle: false,
                relatedParty: [{ id: 'test', role: 'Seller' }],
                validFor: { startDateTime: '2010-04-12' },
                attachment: [
                    {
                        name: 'Profile Picture',
                        attachmentType: 'image/png',
                        url: 'https://example.com/image.png'
                    },
                    {
                        name: 'Manual',
                        attachmentType: 'application/pdf',
                        url: 'https://example.com/manual.pdf'
                    }
                ]
            };

            checkProductCreationResult(catalogApi, buildProductRequest(body), null, null, done);
        });

        it('should reject a PDF used as the product profile picture', function(done) {
            const catalogApi = mockCatalogAPI(isOwnerTrue, storeValidatorOk);
            const body = {
                name: 'Product with invalid image',
                description: 'test',
                isBundle: false,
                relatedParty: [{ id: 'test', role: 'Seller' }],
                validFor: { startDateTime: '2010-04-12' },
                attachment: [{
                    name: 'Profile Picture',
                    attachmentType: 'application/pdf',
                    url: 'https://example.com/document.pdf'
                }]
            };

            checkProductCreationResult(
                catalogApi,
                buildProductRequest(body),
                422,
                INVALID_PRODUCT_IMAGE_TYPE,
                done
            );
        });

        it('should not allow to create non-owned products', function(done) {
            testCreateProduct(storeValidatorOk, 403, INVALID_USER_CREATE, false, null, null, done);
        });

        it('should not allow to create products that cannot be retrieved from the Store', function(done) {
            var storeErrorStatus = 400;
            var storeErrorMessage = 'Invalid product';

            var storeValidatorErr = function(body, user, callback) {
                callback({ status: storeErrorStatus, message: storeErrorMessage });
            };

            // Actual call
            // isOwner does not matter when productRequestFails is set to true
            testCreateProduct(storeValidatorErr, storeErrorStatus, storeErrorMessage, true, null, null, done);
        });

        it('should not allow sellers to create products with Compliance:VC', function(done) {
            const catalogApi = mockCatalogAPI(isOwnerTrue, storeValidatorOk);
            const body = {
                name: 'Product with forged compliance credential',
                description: 'test',
                isBundle: false,
                relatedParty: [{ id: 'test', role: 'Seller' }],
                validFor: { startDateTime: '2010-04-12' },
                productSpecCharacteristic: [{
                    id: 'compliance-characteristic',
                    name: 'Compliance:VC',
                    productSpecCharacteristicValue: [{ value: 'forged-token' }]
                }]
            };

            checkProductCreationResult(
                catalogApi,
                buildProductRequest(body),
                422,
                INVALID_PRODUCT_CHARACTERISTICS,
                done
            );
        });

        it('should not allow to create products with number type name', function(done) {
            testCreateProduct(storeValidatorOk, 422, 'error', true, 'error', null, done);
        });

        it('should not allow to create non-owned products', function(done) {
            testCreateProduct(storeValidatorOk, 422, 'descr error', true, null, 'descr error', done);
        });

        const testCreateBundle = function(bundles, errorStatus, errorMsg, done) {
            const catalogApi = mockCatalogAPI(function(req, resource) {
                return !(resource.id === '3');
            }, storeValidatorOk);

            const body = mockBundles(bundles);
            const req = buildProductRequest(body);

            checkProductCreationResult(catalogApi, req, errorStatus, errorMsg, done);
        };

        it('should allow to create bundles when all products specs are single and owned by the user', function(done) {
            const bundles = [
                {
                    id: '1',
                    status: 200,
                    body: {
                        id: '1',
                        isBundle: false,
                        lifecycleStatus: 'Active'
                    }
                },
                {
                    id: '2',
                    status: 200,
                    body: {
                        id: '2',
                        isBundle: false,
                        lifecycleStatus: 'Active'
                    }
                }
            ];

            testCreateBundle(bundles, null, null, done);
        });

        it('should not allow to create bundles when less than two bundle products have been included', function(done) {
            testCreateBundle([], 422, MISSING_BUNDLE_PRODUCTS, done);
        });

        it('should not allow to create bundles when the bundle info does not contain an href field', function(done) {
            var bundles = [
                {
                    id: '15',
                    status: 200,
                    body: {}
                },
                {}
            ];

            testCreateBundle(bundles, 422, MISSING_HREF_BUNDLE_INFO, done);
        });

        it('should not allow to create bundles when one of the included bundled products does not exists', function(done) {
            var bundles = [
                {
                    id: '1',
                    status: 200,
                    body: {
                        id: '1',
                        isBundle: false,
                        lifecycleStatus: 'Active'
                    }
                },
                {
                    id: '2',
                    status: 404,
                    body: {}
                }
            ];

            testCreateBundle(bundles, 422, INVALID_PRODUCT, done);
        });

        it('should not allow to create bundles when the user is not owning one of the bundled products', function(done) {
            var bundles = [
                {
                    id: '1',
                    status: 200,
                    body: {
                        id: '1',
                        isBundle: false,
                        lifecycleStatus: 'Active'
                    }
                },
                {
                    id: '3',
                    status: 200,
                    body: {
                        id: '3',
                        isBundle: false,
                        lifecycleStatus: 'Active'
                    }
                }
            ];

            testCreateBundle(bundles, 403, UNAUTHORIZED_BUNDLE, done);
        });

        it('should not allow to create bundles when one of the bundled products is also a bundle', function(done) {
            var bundles = [
                {
                    id: '1',
                    status: 200,
                    body: {
                        id: '1',
                        isBundle: true
                    }
                },
                {
                    id: '2',
                    status: 200,
                    body: {
                        id: '2',
                        isBundle: false,
                        lifecycleStatus: 'Active'
                    }
                }
            ];

            testCreateBundle(bundles, 422, BUNDLE_INSIDE_BUNDLE, done);
        });

        it('should not allow to create bundles with product specs that are not active or launched', function(done) {
            var bundles = [
                {
                    id: '1',
                    status: 200,
                    body: {
                        id: '1',
                        isBundle: false,
                        lifecycleStatus: 'Active'
                    }
                },
                {
                    id: '2',
                    status: 200,
                    body: {
                        id: '2',
                        isBundle: false,
                        lifecycleStatus: 'Retired'
                    }
                }
            ];

            testCreateBundle(bundles, 422, INVALID_BUNDLED_PRODUCT_STATUS, done);
        });
    });

    describe('offering price creation', function() {

        const validateOfferingPrice = function(isValidDiscount, isValidAmount, isValidPrice,  offeringPrice, ErrorStatus, ErrorMsg, done) {
            tmfUtils = {
                isValidDiscount: ()=> isValidDiscount,
                isValidAmount: ()=> isValidAmount,
                isValidPrice: ()=> isValidPrice
            }
            var catalogApi = getCatalogApi({}, tmfUtils, {isOwner: validateLoggedOk});
            const req = {
                method: 'POST',
                apiUrl: '/catalog/productOfferingPrice',
                headers: {},
                user: {
                    id: 'test',
                    roles: [{ name: config.roles.seller }]
                },
                body: JSON.stringify(offeringPrice)
            };
            catalogApi.checkPermissions(req, function(err) {
                if (!ErrorStatus && !ErrorMsg) {
                    expect(err).toBe(null);
                } else {
                    expect(err).toEqual(jasmine.objectContaining({ status: ErrorStatus, message: ErrorMsg }));
                }
                done();
            });
        }

        it('should allow to create offering price with valid values', function(done) {
            const offeringPrice = {
                name: 'test',
                description: 'test',
                percentage: 10,
                priceType: 'discount',
                unitOfMeasure:{
                    amount: 120,
                    unit: 'days'
                },
                price: {
                    unit: 'EUR',
                    value: 120
                },
                validFor: {
                    startDateTime: '2017-10-05T10:00:00'
                }
            };

            validateOfferingPrice(true, true, true, offeringPrice, null, null, done);

        });

        it('should allow a one-time component at zero', function(done) {
            const component = { isBundle: false, priceType: 'one time', price: { unit: 'EUR', value: 0 } };
            validateOfferingPrice(true, true, false, component, null, null, done);
        });

        [
            ['one time', 0, 'recurring', 10],
            ['one time', 10, 'one time', '0.00'],
            ['one time', 0, 'one time', 0]
        ].forEach(([firstType, firstPrice, secondType, secondPrice]) => {
            it(`should reject a plan mixing ${firstType} ${firstPrice} and ${secondType} ${secondPrice}`, function(done) {
                const plan = { isBundle: true, bundledPopRelationship: [{ id: 'a' }, { id: 'b' }] };
                nock(SERVER).get('/api/productOfferingPrice').query({ id: 'a,b', limit: '2' }).reply(200, [
                    { id: 'a', isBundle: false, priceType: firstType, price: { unit: 'EUR', value: firstPrice } },
                    { id: 'b', isBundle: false, priceType: secondType, price: { unit: 'EUR', value: secondPrice } }
                ]);
                validateOfferingPrice(true, true, true, plan, 422, INVALID_FREE_PLAN, done);
            });
        });

        it('should not run discount validation for a constraint price', function(done) {
            const offeringPrice = {
                name: 'constraint',
                isBundle: false,
                priceType: 'constraint',
                prodSpecCharValueUse: [{ id: 'characteristic-1', name: 'country' }]
            };

            validateOfferingPrice(false, true, true, offeringPrice, null, null, done);
        });

        it('should allow to create a price plan without a constraint relationship', function(done) {
            const offeringPrice = {
                name: 'test plan',
                isBundle: true,
                bundledPopRelationship: [{
                    id: 'component-1',
                    href: 'component-1'
                }]
            };
            const componentRequest = nock(SERVER)
                .get('/api/productOfferingPrice')
                .query({ id: 'component-1', limit: '1' })
                .reply(200, [{ id: 'component-1', isBundle: false }]);

            validateOfferingPrice(true, true, true, offeringPrice, null, null, function() {
                expect(componentRequest.isDone()).toBe(true);
                done();
            });
        });

        describe('price plan value uses and constraints', function() {
            const valueUses = [{
                id: 'characteristic-1',
                name: 'country',
                productSpecCharacteristicValue: [{ value: 'ES' }]
            }];
            const relationships = [{ id: 'constraint-1', relationshipType: 'constraint' }];

            it('should allow a configuration profile on a plan with one free component', function(done) {
                const plan = {
                    isBundle: true,
                    prodSpecCharValueUse: valueUses,
                    bundledPopRelationship: [{ id: 'component-1', href: 'component-1' }]
                };
                const component = { id: 'component-1', isBundle: false, priceType: 'one time', price: { unit: 'EUR', value: 0 } };
                const lookup = nock(SERVER).get('/api/productOfferingPrice')
                    .query({ id: 'component-1', limit: '1' }).reply(200, [component]);

                validateOfferingPrice(true, true, true, plan, null, null, function() {
                    expect(lookup.isDone()).toBe(true);
                    done();
                });
            });

            it('should reject a plan with its own value uses even when the constraint forbids nothing', function(done) {
                nock(SERVER).get('/api/productOfferingPrice')
                    .query({ id: 'constraint-1', limit: '1' })
                    .reply(200, [{ id: 'constraint-1', isBundle: false, priceType: 'constraint', prodSpecCharValueUse: [] }]);

                validateOfferingPrice(true, true, true, {
                    isBundle: true,
                    prodSpecCharValueUse: valueUses,
                    popRelationship: relationships
                }, 422, INVALID_PRICE_PLAN_CONSTRAINT_PROFILE, done);
            });

            it('should allow a plan with its own value uses and only a discount relationship', function(done) {
                validateOfferingPrice(true, true, true, {
                    isBundle: true,
                    prodSpecCharValueUse: valueUses,
                    popRelationship: [{ id: 'discount-1', relationshipType: 'discount' }]
                }, null, null, done);
            });

            [undefined, [], null].forEach(function(emptyValueUses) {
                it('should allow a constraint when plan value uses are ' + JSON.stringify(emptyValueUses), function(done) {
                    const constraintRequest = nock(SERVER).get('/api/productOfferingPrice')
                        .query({ id: 'constraint-1', limit: '1' })
                        .reply(200, [{ id: 'constraint-1', isBundle: false, priceType: 'constraint' }]);

                    validateOfferingPrice(true, true, true, {
                        isBundle: true,
                        prodSpecCharValueUse: emptyValueUses,
                        popRelationship: relationships
                    }, null, null, function() {
                        expect(constraintRequest.isDone()).toBe(true);
                        done();
                    });
                });
            });
        });

        it('should allow price component values not forbidden by the related partial constraint', function(done) {
            const offeringPrice = {
                name: 'test plan',
                isBundle: true,
                popRelationship: [{
                    id: 'constraint-1',
                    href: 'constraint-1',
                    relationshipType: 'constraint'
                }],
                bundledPopRelationship: [{
                    id: 'component-1',
                    href: 'component-1'
                }, {
                    id: 'component-2',
                    href: 'component-2'
                }]
            };
            const priceRequests = nock(SERVER)
                .get('/api/productOfferingPrice')
                .query({ id: 'constraint-1', limit: '1' })
                .reply(200, [{
                    id: 'constraint-1',
                    isBundle: false,
                    priceType: 'constraint',
                    prodSpecCharValueUse: [{
                        id: 'characteristic-1',
                        name: 'vCores',
                        productSpecCharacteristicValue: [{ valueFrom: 4, valueTo: 10 }]
                    }, {
                        id: 'characteristic-1',
                        name: 'vCores',
                        productSpecCharacteristicValue: [{ valueFrom: 100, valueTo: 386 }]
                    }, {
                        id: 'characteristic-2',
                        name: 'region',
                        productSpecCharacteristicValue: [{ value: 'EU' }, { value: 'US' }]
                    }]
                }])
                .get('/api/productOfferingPrice')
                .query({ id: 'component-1,component-2', limit: '2' })
                .reply(200, [
                    {
                        id: 'component-1',
                        isBundle: false,
                        prodSpecCharValueUse: [{
                            id: 'characteristic-1',
                            name: 'vCores',
                            productSpecCharacteristicValue: [{ valueFrom: 18, valueTo: 64 }]
                        }]
                    }, {
                        id: 'component-2',
                        isBundle: false,
                        prodSpecCharValueUse: [{
                            id: 'characteristic-2',
                            name: 'region',
                            productSpecCharacteristicValue: [{ value: 'APAC' }]
                        }]
                    }
                ]);

            validateOfferingPrice(true, true, true, offeringPrice, null, null, function() {
                expect(priceRequests.isDone()).toBe(true);
                done();
            });
        });

        it('should reject a price component range overlapping any related partial constraint', function(done) {
            const offeringPrice = {
                name: 'test plan',
                isBundle: true,
                popRelationship: [{
                    id: 'constraint-1',
                    relationshipType: 'constraint'
                }],
                bundledPopRelationship: [{ id: 'component-1' }]
            };
            const priceRequests = nock(SERVER)
                .get('/api/productOfferingPrice')
                .query({ id: 'constraint-1', limit: '1' })
                .reply(200, [{
                    id: 'constraint-1',
                    isBundle: false,
                    priceType: 'constraint',
                    prodSpecCharValueUse: [{
                        id: 'characteristic-1',
                        name: 'vCores',
                        productSpecCharacteristicValue: [{ valueFrom: 100, valueTo: 386 }]
                    }, {
                        id: 'characteristic-1',
                        name: 'vCores',
                        productSpecCharacteristicValue: [{ valueFrom: 4, valueTo: 10 }]
                    }]
                }])
                .get('/api/productOfferingPrice')
                .query({ id: 'component-1', limit: '1' })
                .reply(200, [{
                    id: 'component-1',
                    isBundle: false,
                    prodSpecCharValueUse: [{
                        id: 'characteristic-1',
                        name: 'vCores',
                        productSpecCharacteristicValue: [{ valueFrom: 1, valueTo: 18 }]
                    }]
                }]);

            validateOfferingPrice(
                true,
                true,
                true,
                offeringPrice,
                422,
                'The price plan contains a price component that uses a forbidden characteristic',
                function() {
                    expect(priceRequests.isDone()).toBe(true);
                    done();
                }
            );
        });

        it('should not compare a discrete value with a range constraint', function(done) {
            const offeringPrice = {
                name: 'test plan',
                isBundle: true,
                popRelationship: [{
                    id: 'constraint-1',
                    relationshipType: 'constraint'
                }],
                bundledPopRelationship: [{ id: 'component-1' }]
            };
            const priceRequests = nock(SERVER)
                .get('/api/productOfferingPrice')
                .query({ id: 'constraint-1', limit: '1' })
                .reply(200, [{
                    id: 'constraint-1',
                    isBundle: false,
                    priceType: 'constraint',
                    prodSpecCharValueUse: [{
                        id: 'characteristic-1',
                        name: 'vCores',
                        productSpecCharacteristicValue: [{ valueFrom: 4, valueTo: 386 }]
                    }]
                }])
                .get('/api/productOfferingPrice')
                .query({ id: 'component-1', limit: '1' })
                .reply(200, [{
                    id: 'component-1',
                    isBundle: false,
                    prodSpecCharValueUse: [{
                        id: 'characteristic-1',
                        name: 'vCores',
                        productSpecCharacteristicValue: [{ value: 18 }]
                    }]
                }]);

            validateOfferingPrice(
                true,
                true,
                true,
                offeringPrice,
                null,
                null,
                function() {
                    expect(priceRequests.isDone()).toBe(true);
                    done();
                }
            );
        });

        it('should reject a price component that uses a characteristic forbidden by the related constraint', function(done) {
            const offeringPrice = {
                name: 'test plan',
                isBundle: true,
                popRelationship: [{
                    id: 'constraint-1',
                    href: 'constraint-1',
                    relationshipType: 'constraint'
                }],
                bundledPopRelationship: [{
                    id: 'component-1',
                    href: 'component-1'
                }]
            };
            const priceRequests = nock(SERVER)
                .get('/api/productOfferingPrice')
                .query({ id: 'constraint-1', limit: '1' })
                .reply(200, [{
                    id: 'constraint-1',
                    isBundle: false,
                    priceType: 'constraint',
                    prodSpecCharValueUse: [{ id: 'characteristic-1', name: 'country' }]
                }])
                .get('/api/productOfferingPrice')
                .query({ id: 'component-1', limit: '1' })
                .reply(200, [{
                    id: 'component-1',
                    isBundle: false,
                    prodSpecCharValueUse: [
                        { id: 'characteristic-2', name: 'size' },
                        { id: 'legacy-characteristic-id', name: 'country' }
                    ]
                }]);

            validateOfferingPrice(
                true,
                true,
                true,
                offeringPrice,
                422,
                'The price plan contains a price component that uses a forbidden characteristic',
                function() {
                    expect(priceRequests.isDone()).toBe(true);
                    done();
                }
            );
        });

        it('should reject a price plan that references another price plan', function(done) {
            const offeringPrice = {
                name: 'test plan',
                isBundle: true,
                bundledPopRelationship: [{ id: 'plan-1', href: 'plan-1' }]
            };
            const componentRequest = nock(SERVER)
                .get('/api/productOfferingPrice')
                .query({ id: 'plan-1', limit: '1' })
                .reply(200, [{ id: 'plan-1', isBundle: true }]);

            validateOfferingPrice(
                true,
                true,
                true,
                offeringPrice,
                422,
                'The price plan can only contain price components with isBundle set to false',
                function() {
                    expect(componentRequest.isDone()).toBe(true);
                    done();
                }
            );
        });

        it('should reject a constraint price included as a bundled price component', function(done) {
            const offeringPrice = {
                name: 'test plan',
                isBundle: true,
                bundledPopRelationship: [{ id: 'constraint-1', href: 'constraint-1' }]
            };
            const componentRequest = nock(SERVER)
                .get('/api/productOfferingPrice')
                .query({ id: 'constraint-1', limit: '1' })
                .reply(200, [{
                    id: 'constraint-1',
                    isBundle: false,
                    priceType: 'constraint'
                }]);

            validateOfferingPrice(
                true,
                true,
                true,
                offeringPrice,
                422,
                'A constraint price cannot be included as a price component of a price plan',
                function() {
                    expect(componentRequest.isDone()).toBe(true);
                    done();
                }
            );
        });

        it('should reject a price plan when a referenced price component does not exist', function(done) {
            const offeringPrice = {
                name: 'test plan',
                isBundle: true,
                bundledPopRelationship: [{ id: 'component-1', href: 'component-1' }]
            };
            const componentRequest = nock(SERVER)
                .get('/api/productOfferingPrice')
                .query({ id: 'component-1', limit: '1' })
                .reply(200, []);

            validateOfferingPrice(
                true,
                true,
                true,
                offeringPrice,
                422,
                'The price component component-1 referenced by the price plan cannot be accessed or does not exist',
                function() {
                    expect(componentRequest.isDone()).toBe(true);
                    done();
                }
            );
        });

        it('should not allow to create offering price with invalid percentage', function(done) {
            const offeringPrice = {
                name: 'test',
                description: 'test',
                priceType: 'discount',
                validFor: {
                    startDateTime: '2017-10-05T10:00:00'
                }
            };

            validateOfferingPrice(false, true, true, offeringPrice, 422, 'Discount must be either a number or a string representing a number, percentage must be between 0 and 100 and fixed amount must be higher than 0', done);

        });

        it('should not allow to create offering price with invalid amount', function(done) {
            const offeringPrice = {
                name: 'test',
                description: 'test',
                unitOfMeasure:{
                    amount: 120,
                    unit: 'days'
                },
                validFor: {
                    startDateTime: '2017-10-05T10:00:00'
                }
            };

            validateOfferingPrice(true, false, true, offeringPrice, 422, 'Amount must be either a number or a string representing a number greater than 0', done);

        });

        it('should not allow to create offering price with invalid price', function(done) {
            const offeringPrice = {
                name: 'test',
                description: 'test',
                price: {
                    unit: 'EUR',
                    value: 120
                },
                validFor: {
                    startDateTime: '2017-10-05T10:00:00'
                }
            };

            validateOfferingPrice(true, true, false, offeringPrice, 422, 'Price must be either a number or a string representing a number between 0 and 1.000.000.000 and it must follow the ISO 4217 standard', done);

        });

        it('should not allow to update offering price when fixed is invalid', function(done) {
            const offeringPrice = {
                name: 'test',
                priceType: 'discount',
                price: {
                    value: -1,
                    unit: "EUR"
                },
                unitOfMeasure:{
                    amount: 120,
                    unit: 'days'
                },
                validFor: {
                    startDateTime: '2017-10-05T10:00:00'
                }
            };

            validateOfferingPrice(false, true, true, offeringPrice, 422, 'Discount must be either a number or a string representing a number, percentage must be between 0 and 100 and fixed amount must be higher than 0', done);
        });

    });

    const testCreateCategory = function(
        admin,
        category,
        categoriesRequest,
        parentCategoryRequest,
        errorStatus,
        errorMsg,
        done
    ) {
        const checkRoleMethod = jasmine.createSpy();
        checkRoleMethod.and.returnValues(admin);

        const utils = {
            validateLoggedIn: validateLoggedOk,
            hasRole: checkRoleMethod
        };

        const catalogApi = getCatalogApi({}, {}, utils);

        // Basic properties
        const userName = 'test';
        const protocol = config.endpoints.catalog.appSsl ? 'https' : 'http';
        const url = protocol + '://' + config.endpoints.catalog.host + ':' + config.endpoints.catalog.port;
        const apiPath = '/api';
        const catalogPath = '/category';

        category.validFor = {};
        // Call the method
        const req = {
            method: 'POST',
            apiUrl: catalogPath,
            user: {
                id: userName,
                roles: [{ name: config.roles.seller }]
            },
            body: JSON.stringify(category)
        };

        // Mock server used by the proxy to check if there are another category with the same properties
        if (categoriesRequest) {
            nock(url)
                .get(apiPath + catalogPath + categoriesRequest.query)
                .reply(categoriesRequest.status, categoriesRequest.body);
        }

        // Mock server used by the proxy to check if the parent category is valid
        if (parentCategoryRequest) {
            nock(url)
                .get(apiPath + catalogPath + '/' + category.parentId)
                .reply(parentCategoryRequest.status);
        }

        catalogApi.checkPermissions(req, function(err) {
            if (!errorStatus && !errorMsg) {
                expect(err).toBe(null);
            } else {
                expect(err.status).toBe(errorStatus);
                expect(err.message).toBe(errorMsg);
            }

            done();
        });
    };

    it('should allow to create category', function(callback) {
        const categoryName = 'example';

        const categoriesRequest = {
            query: '?lifecycleStatus=Launched&name=' + categoryName + '&isRoot=true',
            status: 200,
            body: []
        };

        testCreateCategory(true, { name: categoryName }, categoriesRequest, null, null, null, callback);
    });

    it('should not allow to create category when existing categories cannot be checked', function(callback) {
        var categoryName = 'example';

        var categoriesRequest = {
            query: '?lifecycleStatus=Launched&name=' + categoryName + '&isRoot=true',
            status: 500,
            body: 'ERROR'
        };

        testCreateCategory(
            true,
            { name: categoryName },
            categoriesRequest,
            null,
            500,
            CATEGORIES_CANNOT_BE_CHECKED,
            callback
        );
    });

    it('should not allow to create root category if there is a root category with the same name', function(callback) {
        var categoryName = 'example';

        var categoriesRequest = {
            query: '?lifecycleStatus=Launched&name=' + categoryName + '&isRoot=true',
            status: 200,
            body: [{}]
        };

        testCreateCategory(true, { name: categoryName }, categoriesRequest, null, 409, CATEGORY_EXISTS, callback);
    });

    it('should not allow to create non-root category if there is another category at the same level with the same name', function(callback) {
        var categoryName = 'example';
        var parentId = 7;

        var categoriesRequest = {
            query: '?lifecycleStatus=Launched&name=' + categoryName + '&parentId=' + parentId,
            status: 200,
            body: [{}]
        };

        var parentCategoryName = {
            status: 200
        };

        testCreateCategory(
            true,
            { name: categoryName, isRoot: false, parentId: parentId },
            categoriesRequest,
            parentCategoryName,
            409,
            CATEGORY_EXISTS,
            callback
        );
    });

    it('should not allow non-admin users to create categories', function(callback) {
        testCreateCategory(false, {}, null, null, 403, 'Only administrators can create categories', callback);
    });

    it('should not allow to create categories when name is not included', function(callback) {
        testCreateCategory(true, { isRoot: true }, null, null, 400, CATEGORY_NAME_MISSING, callback);
    });

    it('should not allow to create categories when parentId is included for root categories', function(callback) {
        testCreateCategory(true, { parentId: 7, isRoot: true }, null, null, 400, PARENT_ID_INCLUDED, callback);
    });

    it('should not allow to create categories non-root categories without parent', function(callback) {
        testCreateCategory(true, { isRoot: false }, null, null, 400, MISSING_PARENT_ID, callback);
    });

    it('should not allow to create categories non-root with invalid parent', function(callback) {
        var category = {
            name: 'example',
            isRoot: false,
            parentId: 'wrong'
        };

        var parentCategoryRequest = {
            status: 404
        };

        testCreateCategory(
            true,
            category,
            null,
            parentCategoryRequest,
            400,
            INVALID_CATEGORY_ID + category.parentId,
            callback
        );
    });

    it('should not allow to create non-root category when parent category cannot be checked', function(callback) {
        var parentId = 'wrong';

        var category = {
            name: 'example',
            isRoot: false,
            parentId: parentId
        };

        var parentCategoryRequest = {
            status: 500
        };

        var errorMsg = CATEGORY_CANNOT_BE_CHECKED[0] + category.parentId + CATEGORY_CANNOT_BE_CHECKED[1];

        testCreateCategory(true, category, null, parentCategoryRequest, 500, errorMsg, callback);
    });

    var testCreateCatalog = function(admin, owner, catalog, catalogRequest, errorStatus, errorMsg, updated, done, vNameF, vDescrF) {
        var checkRoleMethod = jasmine.createSpy();
        checkRoleMethod.and.returnValues(admin);

        var nowStr = '2017-10-06T10:00:00.000Z';
        jasmine.clock().mockDate(new Date(nowStr));

        var updateBody = jasmine.createSpy();

        var utils = {
            validateLoggedIn: validateLoggedOk,
            hasRole: checkRoleMethod,
            updateBody: updateBody
        };

        var tmfUtils = {
            isOwner: owner ? isOwnerTrue : isOwnerFalse,
            validateNameField: vNameF ? ()=> vNameF : ()=> null,
            validateDescriptionField: vDescrF ? ()=> vDescrF : ()=> null,
            isValidStatusTransition: function(firstSt, nextSt) {
                return true;
            },
            attachRelatedPartyObj: async function(type, entity, currentUser) {
                expect(currentUser).toBeDefined();
                expect(currentUser.id).toBeDefined();
                expect(currentUser.partyId).toBeDefined();
                if (type === 'catalogCategory') {
                    entity.relatedParty = deepcopy(entity.relatedParty || []);
                    entity.relatedParty.push({
                        id: currentUser.partyId,
                        href: currentUser.partyId,
                        name: currentUser.id,
                        role: config.roles.seller,
                        '@referredType': currentUser.partyId.includes('organization') ? 'Organization' : 'Individual'
                    });
                    entity.relatedParty.push({
                        id: 'urn:operator',
                        href: 'urn:operator',
                        name: 'operator',
                        role: config.roles.sellerOperator,
                        '@referredType': 'Organization'
                    });
                }
            }
        };

        var catalogApi = getCatalogApi({}, tmfUtils, utils);

        // Basic properties
        var userName = 'test';
        var userId = 'test-user-id';
        var protocol = config.endpoints.catalog.appSsl ? 'https' : 'http';
        var url = protocol + '://' + config.endpoints.catalog.host + ':' + config.endpoints.catalog.port;
        var catalogPath = '/catalog';
        var categoryPath = '/category';
        const apiPath = '/api';

        // Call the method
        var req = {
            method: 'POST',
            apiUrl: catalogPath,
            user: {
                id: userId,
                partyId: userName,
                roles: [{ name: config.roles.seller }]
            },
            body: JSON.stringify(catalog)
        };

        // Mock call for creating category
        var test_category = {
            id: 'urn:test_category',
            href: 'urn:test_category',
            name: 'test_category'
        }
        let categoryCreationPayload = null;
        nock(url)
            .post(apiPath + categoryPath, (payload) => {
                categoryCreationPayload = payload;
                return true;
            })
            .reply(201, test_category)

        // Mock server used by the proxy to check if there is another catalog with the same name
        if (catalogRequest) {
            nock(url)
                .get(apiPath + catalogPath + catalogRequest.query)
                .reply(catalogRequest.status, catalogRequest.body);
        }

        catalogApi.checkPermissions(req, function(err) {
            if (!errorStatus && !errorMsg) {
                expect(err).toBe(null);
                if (updated) {
                    // Valid for field should have been injected
                    var expCat = JSON.parse(JSON.stringify(catalog));
                    const expectedCategoryRelatedParty = [{
                        id: userName,
                        href: userName,
                        name: userId,
                        role: config.roles.seller,
                        '@referredType': userName.includes('organization') ? 'Organization' : 'Individual'
                    }, {
                        id: 'urn:operator',
                        href: 'urn:operator',
                        name: 'operator',
                        role: config.roles.sellerOperator,
                        '@referredType': 'Organization'
                    }];
                    expCat.validFor = {
                        startDateTime: nowStr
                    };
                    expCat.category = [test_category]
                    expect(utils.updateBody).toHaveBeenCalledWith(req, expCat);
                    expect(categoryCreationPayload.relatedParty).toEqual(expectedCategoryRelatedParty);
                }
            } else {
                expect(err.status).toBe(errorStatus);
                expect(err.message).toBe(errorMsg);
            }

            done();
        });
    };

    it('should allow to create owned catalog', function(done) {
        const catalogName = 'example';

        const catalogRequest = {
            query: '?name=' + catalogName,
            status: 200,
            body: []
        };

        testCreateCatalog(true, isOwnerTrue, { name: catalogName }, catalogRequest, null, null, true, done);
    });

    it('should create the catalog category with the current user related party', function(done) {
        const catalogName = 'example';
        const catalogRequest = {
            query: '?name=' + catalogName,
            status: 200,
            body: []
        };

        testCreateCatalog(true, isOwnerTrue, {
            name: catalogName,
            relatedParty: [{
                id: 'urn:organization:seller',
                href: 'urn:organization:seller',
                name: 'Seller',
                role: config.roles.seller,
                '@referredType': 'Organization'
            }]
        }, catalogRequest, null, null, true, done);
    });

    it('should allow to create an owned catalog providing the validFor field', function(done) {
        var catalogName = 'example';

        var catalogRequest = {
            query: '?name=' + catalogName,
            status: 200,
            body: []
        };

        testCreateCatalog(
            true,
            isOwnerTrue,
            { name: catalogName, validFor: '2017-10-05T10:00:00' },
            catalogRequest,
            null,
            null,
            false,
            done
        );
    });

    it('should not allow to create owned catalog if name validator fails', function(done) {
        var catalogName = 'example' + new Array(100000).join('a');

        var catalogRequest = {
            query: '?name=' + catalogName,
            status: 200,
            body: []
        };

        testCreateCatalog(true, isOwnerTrue, { name: catalogName }, catalogRequest, 422, 'error', false, done, 'error', null);
    });

    it('should not allow to create owned catalog with 100.0000+ characters description', function(done) {
        var catalogName = 'test';
        var catalogDescription = 'example' + new Array(100000).join('e');
        var catalogRequest = {
            query: '?name=' + catalogName,
            status: 200,
            body: []
        };

        testCreateCatalog(true, isOwnerTrue, { name: catalogName, description: catalogDescription}, catalogRequest, 422, 'descr error', false, done, null, 'descr error');
    });

    it('should not allow to create not owned catalog', function(done) {
        var catalogName = 'example';

        var catalogRequest = {
            query: '?name=' + catalogName,
            status: 200,
            body: []
        };

        testCreateCatalog(
            true,
            isOwnerFalse,
            { name: catalogName, validFor: '2017-10-05T10:00:00' },
            catalogRequest,
            null,
            null,
            false,
            done
        );
    });

    it('should not allow to create catalog when existing catalogs cannot be checked', function(done) {
        var catalogName = 'example';

        var catalogRequest = {
            query: '?name=' + catalogName,
            status: 500,
            body: 'ERROR'
        };

        testCreateCatalog(
            true,
            isOwnerFalse,
            { name: catalogName },
            catalogRequest,
            500,
            CATALOG_CANNOT_BE_CHECKED,
            false,
            done
        );
    });

    it('should not allow to create catalog if there is a catalog with the same name', function(done) {
        var catalogName = 'example';

        var catalogRequest = {
            query: '?name=' + catalogName,
            status: 200,
            body: [{}]
        };

        testCreateCatalog(true, isOwnerFalse, { name: catalogName }, catalogRequest, 409, CATALOG_EXISTS, false, done);
    });

    it('should not allow to create catalog with < character in name', function(done) {
        var catalogName = 'catalog<test';
        testCreateCatalog(true, isOwnerTrue, { name: catalogName }, null, 400, CATALOG_INVALID_CHARS, false, done);
    });

    it('should not allow to create catalog with > character in name', function(done) {
        var catalogName = 'catalog>test';
        testCreateCatalog(true, isOwnerTrue, { name: catalogName }, null, 400, CATALOG_INVALID_CHARS, false, done);
    });

    it('should not allow to create catalog with % character in name', function(done) {
        var catalogName = 'catalog%20test';
        testCreateCatalog(true, isOwnerTrue, { name: catalogName }, null, 400, CATALOG_INVALID_CHARS, false, done);
    });

    it('should not allow to create catalog with " character in name', function(done) {
        var catalogName = 'catalog"test';
        testCreateCatalog(true, isOwnerTrue, { name: catalogName }, null, 400, CATALOG_INVALID_CHARS, false, done);
    });

    it('should not allow to create catalog with | character in name', function(done) {
        var catalogName = 'catalog|test';
        testCreateCatalog(true, isOwnerTrue, { name: catalogName }, null, 400, CATALOG_INVALID_CHARS, false, done);
    });

    ["O'Brien's Catalogue", "'Tis the Season", "Union Bakers'"].forEach((name) => {
        it(`should allow creating a catalog named ${name}`, function(done) {
            const catalogRequest = { query: '?name=' + encodeURIComponent(name), status: 200, body: [] };
            testCreateCatalog(true, isOwnerTrue, { name }, catalogRequest, null, null, true, done);
        });
    });

    it('should reject a duplicate catalog name containing apostrophes', function(done) {
        const name = "O'Brien's Catalogue";
        const catalogRequest = { query: '?name=' + encodeURIComponent(name), status: 200, body: [{ id: '8', name }] };
        testCreateCatalog(true, isOwnerTrue, { name }, catalogRequest, 409, CATALOG_EXISTS, false, done);
    });

    ["'", "'Express'", " 'Express' "].forEach((name) => {
        it(`should reject unsupported apostrophes in catalog name ${name}`, function(done) {
            testCreateCatalog(true, isOwnerTrue, { name }, null, 400, CATALOG_INVALID_CHARS, false, done);
        });
    });

    it('should not allow to create catalog with multiple invalid characters in name', function(done) {
        var catalogName = 'catalog<>%test';
        testCreateCatalog(true, isOwnerTrue, { name: catalogName }, null, 400, CATALOG_INVALID_CHARS, false, done);
    });

    /// ///////////////////////////////////////////////////////////////////////////////////////////
    /// //////////////////////////////////// UPDATE & DELETE //////////////////////////////////////
    /// ///////////////////////////////////////////////////////////////////////////////////////////

    // OFFERING PRICE
    describe('Update offering price', function() {
        const protocol = config.endpoints.catalog.appSsl ? 'https' : 'http';
        const serverUrl = protocol + '://' + config.endpoints.catalog.host + ':' + config.endpoints.catalog.port;
        const testUpdateOfferingPrice = function(
            offeringPrice,
            nockResponse,
            isValidDiscount,
            isValidAmount,
            isValidPrice,
            expectedErrorStatus,
            expectedErrorMsg,
            done,
            expectedSchema
        ) {
            const updateBody = jasmine.createSpy();
            var utils = {
                validateLoggedIn: validateLoggedOk,
                updateBody: updateBody
            };

            var tmfUtils = {
                isOwner: isOwnerTrue,
                isValidDiscount: () => isValidDiscount,
                isValidAmount: () => isValidAmount,
                isValidPrice: () => isValidPrice,
                isValidStatusTransition: function(firstSt, nextSt) {
                    return true;
                }
            };

            var catalogApi = getCatalogApi({}, tmfUtils, utils);

            const req = {
                method: 'PATCH',
                apiUrl: '/catalog/productOfferingPrice/1',
                user: {
                    id: 'test',
                    roles: [{ name: config.roles.seller }]
                },
                body: JSON.stringify(offeringPrice)
            };

            catalogApi.checkPermissions(req, function(err) {
                if (!expectedErrorStatus && !expectedErrorMsg) {
                    expect(err).toBe(null);
                } else {
                    expect(err).toEqual(jasmine.objectContaining({ status: expectedErrorStatus, message: expectedErrorMsg }));
                }
                if(nockResponse){
                    // verify nock url has been requested
                    expect(nock.isDone()).toBe(true);
                }
                if (expectedSchema) {
                    expect(updateBody).toHaveBeenCalledWith(req, jasmine.objectContaining({
                        '@schemaLocation': expectedSchema
                    }));
                }
                done()
            }
            );
        };
        it('should allow to update owned offering price', function(done) {
            const offeringPrice = {
                owner: true,
                lifecycleStatus: 'active',
            };
            const nockMock = nock(serverUrl).get('/api/productOfferingPrice/1').reply(200, {
                id: '1'
            });

            testUpdateOfferingPrice(
                offeringPrice,
                nockMock,
                true,
                true,
                true,
                null,
                null,
                done,
                config.priceCompSchema
            );
        });

        it('should use the stored one-time type when changing the price to zero', function(done) {
            const lookup = nock(serverUrl).get('/api/productOfferingPrice/1')
                .reply(200, { id: '1', isBundle: false, priceType: 'one time', price: { unit: 'EUR', value: 5 } })
                .get('/api/productOfferingPrice')
                .query({ 'bundledPopRelationship.id': '1', limit: '100', offset: '0' })
                .reply(200, [{ isBundle: true, bundledPopRelationship: [{ id: '1' }] }]);
            testUpdateOfferingPrice({ price: { unit: 'EUR', value: '0.00' } }, lookup, true, true, false, null, null, done);
        });

        it('should reject setting a component to zero if any of its plans has other components', function(done) {
            const lookup = nock(serverUrl).get('/api/productOfferingPrice/1')
                .reply(200, { id: '1', isBundle: false, priceType: 'one time', price: { unit: 'EUR', value: 5 } })
                .get('/api/productOfferingPrice')
                .query({ 'bundledPopRelationship.id': '1', limit: '100', offset: '0' })
                .reply(200, [
                    { isBundle: true, bundledPopRelationship: [{ id: '1' }] },
                    { isBundle: true, bundledPopRelationship: [{ id: '1' }, { id: '2' }] }
                ]);
            testUpdateOfferingPrice({ price: { unit: 'EUR', value: 0 } }, lookup, true, true, false, 422, INVALID_FREE_PLAN, done);
        });

        it('should reject adding a component to a free plan', function(done) {
            const lookup = nock(serverUrl).get('/api/productOfferingPrice/1')
                .reply(200, { id: '1', isBundle: true, bundledPopRelationship: [{ id: 'a' }] })
                .get('/api/productOfferingPrice').query({ id: 'a,b', limit: '2' }).reply(200, [
                    { id: 'a', isBundle: false, priceType: 'one time', price: { unit: 'EUR', value: 0 } },
                    { id: 'b', isBundle: false, priceType: 'usage', price: { unit: 'EUR', value: 10 } }
                ]);
            const patch = { bundledPopRelationship: [{ id: 'a' }, { id: 'b' }] };
            testUpdateOfferingPrice(patch, lookup, true, true, true, 422, INVALID_FREE_PLAN, done);
        });

        it('should reject changing a free component to usage without changing the amount', function(done) {
            const lookup = nock(serverUrl).get('/api/productOfferingPrice/1').reply(200, {
                id: '1', isBundle: false, priceType: 'one time', price: { unit: 'EUR', value: 0 }
            });
            testUpdateOfferingPrice({ priceType: 'usage' }, lookup, true, true, false, 422,
                'Price must be either a number or a string representing a number between 0 and 1.000.000.000 and it must follow the ISO 4217 standard', done);
        });

        it('should reject changing isBundle when updating an offering price', function(done) {
            const offeringPrice = {
                isBundle: true
            };
            const nockMock = nock(serverUrl).get('/api/productOfferingPrice/1').reply(200, {
                id: '1',
                isBundle: false
            });

            testUpdateOfferingPrice(
                offeringPrice,
                nockMock,
                true,
                true,
                true,
                403,
                'Field isBundle cannot be modified',
                done
            );
        });

        describe('price plan value uses and constraints', function() {
            const valueUses = [{
                id: 'characteristic-1',
                name: 'country',
                productSpecCharacteristicValue: [{ value: 'ES' }]
            }];
            const relationships = [{ id: 'constraint-1', relationshipType: 'constraint' }];

            [
                {
                    description: 'linking a constraint to a plan that already has value uses',
                    previous: { prodSpecCharValueUse: valueUses },
                    patch: { popRelationship: relationships }
                },
                {
                    description: 'adding value uses to a plan that already has a constraint',
                    previous: { popRelationship: relationships },
                    patch: { prodSpecCharValueUse: valueUses }
                },
                {
                    description: 'adding both value uses and a constraint in one patch',
                    previous: {},
                    patch: { prodSpecCharValueUse: valueUses, popRelationship: relationships }
                },
                {
                    description: 'keeping an existing conflicting configuration in an unrelated patch',
                    previous: { prodSpecCharValueUse: valueUses, popRelationship: relationships },
                    patch: { description: 'Updated description' }
                }
            ].forEach(function(testCase) {
                it('should reject ' + testCase.description, function(done) {
                    const priceRequest = nock(serverUrl).get('/api/productOfferingPrice/1')
                        .reply(200, { id: '1', isBundle: true, ...testCase.previous });
                    nock(serverUrl).get('/api/productOfferingPrice')
                        .query({ id: 'constraint-1', limit: '1' })
                        .reply(200, [{ id: 'constraint-1', isBundle: false, priceType: 'constraint' }]);

                    testUpdateOfferingPrice(testCase.patch, null, true, true, true,
                        422, INVALID_PRICE_PLAN_CONSTRAINT_PROFILE, function() {
                            expect(priceRequest.isDone()).toBe(true);
                            done();
                        });
                });
            });

            [
                {
                    description: 'clearing value uses while linking a constraint',
                    previous: { prodSpecCharValueUse: valueUses },
                    patch: { prodSpecCharValueUse: [], popRelationship: relationships }
                },
                {
                    description: 'removing the constraint while setting value uses',
                    previous: { popRelationship: relationships },
                    patch: { prodSpecCharValueUse: valueUses, popRelationship: [] }
                },
                {
                    description: 'fixing an existing conflict by clearing value uses',
                    previous: { prodSpecCharValueUse: valueUses, popRelationship: relationships },
                    patch: { prodSpecCharValueUse: [] }
                },
                {
                    description: 'fixing an existing conflict by removing the constraint',
                    previous: { prodSpecCharValueUse: valueUses, popRelationship: relationships },
                    patch: { popRelationship: [] }
                }
            ].forEach(function(testCase) {
                it('should allow ' + testCase.description, function(done) {
                    const priceRequests = nock(serverUrl).get('/api/productOfferingPrice/1')
                        .reply(200, { id: '1', isBundle: true, ...testCase.previous });
                    if (testCase.patch.popRelationship && testCase.patch.popRelationship.length > 0) {
                        priceRequests.get('/api/productOfferingPrice')
                            .query({ id: 'constraint-1', limit: '1' })
                            .reply(200, [{ id: 'constraint-1', isBundle: false, priceType: 'constraint' }]);
                    }

                    testUpdateOfferingPrice(testCase.patch, priceRequests, true, true, true, null, null, done);
                });
            });
        });

        it('should allow a free plan and a paid plan to share a constraint', function(done) {
            const lookup = nock(serverUrl).get('/api/productOfferingPrice/1')
                .reply(200, { id: '1', isBundle: false, priceType: 'constraint' })
                .get('/api/productOfferingPrice').query({ 'popRelationship.id': '1', limit: '100', offset: '0' })
                .reply(200, ['a', 'b'].map(id => ({
                    isBundle: true, bundledPopRelationship: [{ id }],
                    popRelationship: [{ id: '1', relationshipType: 'constraint' }]
                })))
                .get('/api/productOfferingPrice').query({ id: 'a,b', limit: '2' }).reply(200, [
                    { id: 'a', isBundle: false, priceType: 'one time', price: { unit: 'EUR', value: 0 } },
                    { id: 'b', isBundle: false, priceType: 'one time', price: { unit: 'EUR', value: 10 } }
                ]);
            const patch = { prodSpecCharValueUse: [{ name: 'country', productSpecCharacteristicValue: [{ value: 'ES' }] }] };
            testUpdateOfferingPrice(patch, lookup, true, true, true, null, null, done);
        });

        it('should reject a partial constraint update that forbids an existing component value', function(done) {
            const offeringPrice = {
                prodSpecCharValueUse: [{
                    id: 'characteristic-1',
                    name: 'country',
                    productSpecCharacteristicValue: [{ value: 'ES' }, { value: 'DE' }]
                }]
            };
            const nockMock = nock(serverUrl)
                .get('/api/productOfferingPrice/1')
                .reply(200, {
                    id: '1',
                    isBundle: false,
                    priceType: 'constraint'
                })
                .get('/api/productOfferingPrice')
                .query({
                    'popRelationship.id': '1',
                    limit: '100',
                    offset: '0'
                })
                .reply(200, [{
                    id: 'plan-1',
                    isBundle: true,
                    popRelationship: [{ id: '1', relationshipType: 'constraint' }],
                    bundledPopRelationship: [{ id: 'component-1', href: 'component-1' }]
                }])
                .get('/api/productOfferingPrice')
                .query({ id: 'component-1', limit: '1' })
                .reply(200, [{
                    id: 'component-1',
                    isBundle: false,
                    priceType: 'recurring',
                    prodSpecCharValueUse: [{
                        id: 'legacy-characteristic-id',
                        name: 'country',
                        productSpecCharacteristicValue: [{ value: 'DE' }]
                    }]
                }]);

            testUpdateOfferingPrice(
                offeringPrice,
                nockMock,
                true,
                true,
                true,
                422,
                'The price plan contains a price component that uses a forbidden characteristic',
                done
            );
        });

        it('should reject a new price component that uses a characteristic forbidden by the plan constraint', function(done) {
            const offeringPrice = {
                bundledPopRelationship: [{ id: 'component-1', href: 'component-1' }]
            };
            const nockMock = nock(serverUrl)
                .get('/api/productOfferingPrice/1')
                .reply(200, {
                    id: '1',
                    isBundle: true,
                    popRelationship: [{
                        id: 'constraint-1',
                        href: 'constraint-1',
                        relationshipType: 'constraint'
                    }]
                })
                .get('/api/productOfferingPrice')
                .query({ id: 'constraint-1', limit: '1' })
                .reply(200, [{
                    id: 'constraint-1',
                    isBundle: false,
                    priceType: 'constraint',
                    prodSpecCharValueUse: [{ id: 'characteristic-1', name: 'country' }]
                }])
                .get('/api/productOfferingPrice')
                .query({ id: 'component-1', limit: '1' })
                .reply(200, [{
                    id: 'component-1',
                    isBundle: false,
                    priceType: 'recurring',
                    prodSpecCharValueUse: [{ id: 'legacy-characteristic-id', name: 'country' }]
                }]);

            testUpdateOfferingPrice(
                offeringPrice,
                nockMock,
                true,
                true,
                true,
                422,
                'The price plan contains a price component that uses a forbidden characteristic',
                done
            );
        });

        it('should allow a price component update that does not overlap its price plan partial constraint', function(done) {
            const offeringPrice = {
                prodSpecCharValueUse: [{
                    id: 'characteristic-1',
                    name: 'vCores',
                    productSpecCharacteristicValue: [{ valueFrom: 18, valueTo: 64 }]
                }]
            };
            const nockMock = nock(serverUrl)
                .get('/api/productOfferingPrice/1')
                .reply(200, {
                    id: '1',
                    isBundle: false
                })
                .get('/api/productOfferingPrice')
                .query({
                    'bundledPopRelationship.id': '1',
                    limit: '100',
                    offset: '0'
                })
                .reply(200, [{
                    id: 'plan-1',
                    isBundle: true,
                    popRelationship: [{ id: 'constraint-1', relationshipType: 'constraint' }]
                }])
                .get('/api/productOfferingPrice')
                .query({ id: 'constraint-1', limit: '1' })
                .reply(200, [{
                    id: 'constraint-1',
                    isBundle: false,
                    priceType: 'constraint',
                    prodSpecCharValueUse: [{
                        id: 'characteristic-1',
                        name: 'vCores',
                        productSpecCharacteristicValue: [{ valueFrom: 100, valueTo: 386 }]
                    }]
                }]);

            testUpdateOfferingPrice(
                offeringPrice,
                nockMock,
                true,
                true,
                true,
                null,
                null,
                done
            );
        });

        it('should reject a price component update that overlaps any price plan partial constraint', function(done) {
            const offeringPrice = {
                prodSpecCharValueUse: [{
                    id: 'characteristic-1',
                    name: 'vCores',
                    productSpecCharacteristicValue: [{ valueFrom: 1, valueTo: 18 }]
                }]
            };
            const nockMock = nock(serverUrl)
                .get('/api/productOfferingPrice/1')
                .reply(200, {
                    id: '1',
                    isBundle: false
                })
                .get('/api/productOfferingPrice')
                .query({
                    'bundledPopRelationship.id': '1',
                    limit: '100',
                    offset: '0'
                })
                .reply(200, [{
                    id: 'plan-1',
                    isBundle: true,
                    popRelationship: [{ id: 'constraint-1', relationshipType: 'constraint' }]
                }, {
                    id: 'plan-2',
                    isBundle: true,
                    popRelationship: [{ id: 'constraint-2', relationshipType: 'constraint' }]
                }])
                .get('/api/productOfferingPrice')
                .query({ id: 'constraint-1,constraint-2', limit: '2' })
                .reply(200, [{
                    id: 'constraint-1',
                    isBundle: false,
                    priceType: 'constraint',
                    prodSpecCharValueUse: [{ id: 'characteristic-2', name: 'size' }]
                }, {
                    id: 'constraint-2',
                    isBundle: false,
                    priceType: 'constraint',
                    prodSpecCharValueUse: [{
                        id: 'characteristic-1',
                        name: 'vCores',
                        productSpecCharacteristicValue: [{ valueFrom: 4, valueTo: 386 }]
                    }]
                }]);

            testUpdateOfferingPrice(
                offeringPrice,
                nockMock,
                true,
                true,
                true,
                422,
                'The price component uses a characteristic forbidden by one of its price plans',
                done
            );
        });

        it('should reject a price component update when its price plans cannot be retrieved', function(done) {
            const offeringPrice = {
                prodSpecCharValueUse: [{ id: 'characteristic-1', name: 'country' }]
            };
            const nockMock = nock(serverUrl)
                .get('/api/productOfferingPrice/1')
                .reply(200, {
                    id: '1',
                    isBundle: false
                })
                .get('/api/productOfferingPrice')
                .query({
                    'bundledPopRelationship.id': '1',
                    limit: '100',
                    offset: '0'
                })
                .reply(500);

            testUpdateOfferingPrice(
                offeringPrice,
                nockMock,
                true,
                true,
                true,
                422,
                'The price plans referencing the price component cannot be retrieved',
                done
            );
        });

        it('should not allow to update offering price when offering price cannot be retrieved', function(done) {
            const offeringPrice = {
                owner: true,
                lifecycleStatus: 'active',
            };
            const nockMock = nock(serverUrl).get('/api/productOfferingPrice/1').reply(500, {
                id: '1'
            });

            testUpdateOfferingPrice(offeringPrice, nockMock, true, true, true, 500, FAILED_TO_RETRIEVE, done);
        });

        it('should now allow to update offering price when percentage is invalid', function(done) {
            const offeringPrice = {
                owner: true,
                lifecycleStatus: 'active',
                priceType: 'discount',
                percentage: 200
            };
            const nockMock = nock(serverUrl).get('/api/productOfferingPrice/1').reply(200, {
                id: '1'
            });

            testUpdateOfferingPrice(offeringPrice, nockMock, false, true, true, 422, 'Discount must be either a number or a string representing a number, percentage must be between 0 and 100 and fixed amount must be higher than 0', done);
        });

        it('should now allow to update offering price when amount is invalid', function(done) {
            const offeringPrice = {
                owner: true,
                lifecycleStatus: 'active',
                unitOfMeasure: {
                    amount: 'invalid',
                    unit: 'days'
                }
            };
            const nockMock = nock(serverUrl).get('/api/productOfferingPrice/1').reply(200, {
                id: '1'
            });

            testUpdateOfferingPrice(offeringPrice, nockMock, true, false, true, 422, 'Amount must be either a number or a string representing a number greater than 0', done);
        });

        it('should now allow to update offering price when price is invalid', function(done) {
            const offeringPrice = {
                owner: true,
                lifecycleStatus: 'active',
                price: {
                    unit: 'EUR',
                    value: 'invalid'
                }
            };
            const nockMock = nock(serverUrl).get('/api/productOfferingPrice/1').reply(200, {
                id: '1'
            });

            testUpdateOfferingPrice(offeringPrice, nockMock, true, true, false, 422, 'Price must be either a number or a string representing a number between 0 and 1.000.000.000 and it must follow the ISO 4217 standard', done);
        });
    });

    // ANY ASSET

    var testUpdate = function(method, requestStatus, isOwnerMethod, expStatus, expMsg, done) {
        var checkRoleMethod = jasmine.createSpy();
        checkRoleMethod.and.returnValue(true);

        var tmfUtils = {
            isOwner: isOwnerMethod,
            isValidStatusTransition: function(firstSt, nextSt) {
                return true;
            }
        };

        var utils = {
            validateLoggedIn: validateLoggedOk,
            hasRole: checkRoleMethod
        };

        var catalogApi = getCatalogApi({}, tmfUtils, utils);

        var userName = 'test';
        var path = '/productSpecification/1';
        const backendPath = `/api${path}`
        var protocol = config.endpoints.catalog.appSsl ? 'https' : 'http';
        var url = protocol + '://' + config.endpoints.catalog.host + ':' + config.endpoints.catalog.port;
        var role = 'Seller';

        // User information is send when the request does not fail
        var bodyOk = { relatedParty: [{ id: userName, role: role }], lifecycleStatus: 'Active' };
        var bodyErr = 'Internal Server Error';
        var returnedBody = requestStatus !== 200 ? bodyErr : bodyOk;

        // The mock server that will handle the request
        if (requestStatus != null){
            nock(url)
            .get(backendPath)
            .reply(requestStatus, returnedBody);
        }

        // Call the method
        var req = {
            method: method,
            apiUrl: basepath + path,
            user: {
                id: userName,
                roles: []
            },
            body: {}
        };

        catalogApi.checkPermissions(req, function(err) {
            if (isOwnerMethod() && requestStatus === 200) {
                expect(err).toBe(null);
            } else {
                expect(err.status).toBe(expStatus);
                expect(err.message).toBe(expMsg);
            }

            done();
        });
    };

    it('should allow to to update (PATCH) an owned resource', function(done) {
        testUpdate('PATCH', 200, isOwnerTrue, null, null, done);
    });

    it('should not allow to update (PATCH) a non-owned resource', function(done) {
        testUpdate('PATCH', 200, isOwnerFalse, 403, INVALID_USER_UPDATE, done);
    });

    it('should not allow to update (PATCH) a resource that cannot be checked', function(done) {
        // The value of isOwner does not matter when requestFails is set to true
        testUpdate('PATCH', 500, isOwnerTrue, 500, FAILED_TO_RETRIEVE, done);
    });

    it('should not allow to update (PATCH) a resource that does not exist', function(done) {
        // The value of isOwner does not matter when requestFails is set to true
        testUpdate('PATCH', 404, isOwnerTrue, 404, 'The required resource does not exist', done);
    });

    describe('Delete catalog elements', function() {
        const protocol = config.endpoints.catalog.appSsl ? 'https' : 'http';
        const serverUrl = protocol + '://' + config.endpoints.catalog.host + ':' + config.endpoints.catalog.port;
        const owner = [{ id: 'test', role: 'Seller' }];
        const ONLY_ACTIVE = (name) => 'Only ' + name + 's in Active state can be deleted';

        const getDeleteApi = function(isOwner, complianceCache) {
            const tmfUtils = {
                isOwner: isOwner || (() => true)
            };
            const utils = {
                validateLoggedIn: validateLoggedOk
            };
            return getCatalogApi({}, tmfUtils, utils, null, null, null, null, null, null, null, complianceCache);
        };

        const mockRefs = function(path, query, status, body) {
            return nock(serverUrl).get('/api' + path)
                .query(Object.assign({}, query, { fields: 'id', limit: '1' }))
                .reply(status, body);
        };

        const testDelete = function(apiPath, backendPath, prevStatus, prevBody, isOwner, expectedErr, done, refsMocks, check) {
            nock(serverUrl).get('/api' + backendPath).reply(prevStatus, prevBody);

            const req = {
                method: 'DELETE',
                apiUrl: basepath + apiPath,
                user: { id: 'test', partyId: 'test', roles: [{ name: config.roles.seller }] },
                body: {}
            };

            getDeleteApi(isOwner).checkPermissions(req, function(err) {
                if (expectedErr) {
                    expect(err).toEqual(expectedErr);
                } else {
                    expect(err).toBe(null);
                }
                (refsMocks || []).forEach((mock) => expect(mock.isDone()).toBe(true));
                if (check) {
                    check(req);
                }
                done();
            });
        };

        const productBody = (lifecycleStatus) => ({ id: 'urn:product:1', lifecycleStatus: lifecycleStatus, relatedParty: owner });
        const offeringBody = (lifecycleStatus) => ({ id: 'urn:offering:1', lifecycleStatus: lifecycleStatus, relatedParty: owner });
        const catalogBody = (lifecycleStatus, category) => ({
            id: 'urn:catalog:1',
            lifecycleStatus: lifecycleStatus,
            relatedParty: owner,
            category: category
        });

        // Product specs

        it('should allow to delete an owned Active product spec that is not in use', function(done) {
            testDelete('/productSpecification/urn:product:1', '/productSpecification/urn:product:1', 200,
                productBody('Active'), null, null, done, [
                    mockRefs('/productOffering', { 'productSpecification.id': 'urn:product:1' }, 200, []),
                    mockRefs('/productSpecification', { 'bundledProductSpecification.id': 'urn:product:1' }, 200, [])
                ], (req) => {
                    expect(req.apiUrl).toBe('/catalog/productSpecification/urn:product:1');
                    expect(req.extraData.deletedAsset).toEqual({ type: 'product', body: productBody('Active') });
                });
        });

        it('should not allow to delete a product spec used by offerings', function(done) {
            testDelete('/productSpecification/urn:product:1', '/productSpecification/urn:product:1', 200,
                productBody('Active'), null, {
                    status: 409,
                    message: 'The product spec cannot be deleted because it is used by product offerings or product spec bundles'
                }, done, [
                    mockRefs('/productOffering', { 'productSpecification.id': 'urn:product:1' }, 200, [{ id: 'urn:offering:1' }])
                ]);
        });

        it('should not allow to delete a product spec included in a bundle', function(done) {
            testDelete('/productSpecification/urn:product:1', '/productSpecification/urn:product:1', 200,
                productBody('Active'), null, {
                    status: 409,
                    message: 'The product spec cannot be deleted because it is used by product offerings or product spec bundles'
                }, done, [
                    mockRefs('/productOffering', { 'productSpecification.id': 'urn:product:1' }, 200, []),
                    mockRefs('/productSpecification', { 'bundledProductSpecification.id': 'urn:product:1' }, 200, [{ id: 'urn:product:2' }])
                ]);
        });

        it('should return 500 when the product spec references cannot be checked', function(done) {
            testDelete('/productSpecification/urn:product:1', '/productSpecification/urn:product:1', 200,
                productBody('Active'), null, {
                    status: 500,
                    message: 'It was not possible to check if the product spec is in use'
                }, done, [
                    mockRefs('/productOffering', { 'productSpecification.id': 'urn:product:1' }, 500, {})
                ]);
        });

        ['Launched', 'Retired', 'Obsolete'].forEach((status) => {
            it('should not allow to delete a ' + status + ' product spec', function(done) {
                testDelete('/productSpecification/urn:product:1', '/productSpecification/urn:product:1', 200,
                    productBody(status), null, { status: 409, message: ONLY_ACTIVE('product spec') }, done);
            });
        });

        it('should not allow to delete a non-owned product spec', function(done) {
            testDelete('/productSpecification/urn:product:1', '/productSpecification/urn:product:1', 200,
                productBody('Active'), () => false, {
                    status: 403,
                    message: INVALID_USER_UPDATE
                }, done);
        });

        it('should return 404 when deleting a product spec that does not exist', function(done) {
            testDelete('/productSpecification/urn:product:1', '/productSpecification/urn:product:1', 404,
                {}, null, { status: 404, message: 'The required resource does not exist' }, done);
        });

        it('should return 500 when the product spec to delete cannot be retrieved', function(done) {
            testDelete('/productSpecification/urn:product:1', '/productSpecification/urn:product:1', 500,
                {}, null, { status: 500, message: FAILED_TO_RETRIEVE }, done);
        });

        // Offerings

        it('should allow to delete an owned Active offering that is not bundled', function(done) {
            testDelete('/productOffering/urn:offering:1', '/productOffering/urn:offering:1', 200,
                offeringBody('Active'), null, null, done, [
                    mockRefs('/productOffering', { 'bundledProductOffering.id': 'urn:offering:1' }, 200, [])
                ], (req) => {
                    expect(req.apiUrl).toBe('/catalog/productOffering/urn:offering:1');
                    expect(req.extraData.deletedAsset.type).toBe('offering');
                });
        });

        it('should allow to delete an offering through its catalog path using the plain offering path', function(done) {
            testDelete('/catalog/urn:catalog:1/productOffering/urn:offering:1', '/productOffering/urn:offering:1', 200,
                offeringBody('Active'), null, null, done, [
                    mockRefs('/productOffering', { 'bundledProductOffering.id': 'urn:offering:1' }, 200, [])
                ], (req) => {
                    expect(req.apiUrl).toBe('/catalog/productOffering/urn:offering:1');
                });
        });

        it('should not allow to delete an offering included in a bundle', function(done) {
            testDelete('/productOffering/urn:offering:1', '/productOffering/urn:offering:1', 200,
                offeringBody('Active'), null, {
                    status: 409,
                    message: 'The product offering cannot be deleted because it is included in offering bundles'
                }, done, [
                    mockRefs('/productOffering', { 'bundledProductOffering.id': 'urn:offering:1' }, 200, [{ id: 'urn:offering:2' }])
                ]);
        });

        it('should not allow to delete a Launched offering', function(done) {
            testDelete('/productOffering/urn:offering:1', '/productOffering/urn:offering:1', 200,
                offeringBody('Launched'), null, { status: 409, message: ONLY_ACTIVE('product offering') }, done);
        });

        // Catalogs

        it('should allow to delete an owned Active catalog without offerings', function(done) {
            testDelete('/catalog/urn:catalog:1', '/catalog/urn:catalog:1', 200,
                catalogBody('Active', [{ id: 'urn:category:1' }]), null, null, done, [
                    mockRefs('/productOffering', { category: 'urn:category:1' }, 200, [])
                ], (req) => {
                    expect(req.apiUrl).toBe('/catalog/catalog/urn:catalog:1');
                    expect(req.extraData.deletedAsset.type).toBe('catalog');
                });
        });

        it('should allow to delete an Active catalog without categories', function(done) {
            testDelete('/catalog/urn:catalog:1', '/catalog/urn:catalog:1', 200,
                catalogBody('Active'), null, null, done);
        });

        it('should not allow to delete a catalog with offerings', function(done) {
            testDelete('/catalog/urn:catalog:1', '/catalog/urn:catalog:1', 200,
                catalogBody('Active', [{ id: 'urn:category:1' }]), null, {
                    status: 409,
                    message: 'The catalog cannot be deleted because it contains product offerings'
                }, done, [
                    mockRefs('/productOffering', { category: 'urn:category:1' }, 200, [{ id: 'urn:offering:1' }])
                ]);
        });

        it('should not allow to delete a Launched catalog', function(done) {
            testDelete('/catalog/urn:catalog:1', '/catalog/urn:catalog:1', 200,
                catalogBody('Launched', [{ id: 'urn:category:1' }]), null,
                { status: 409, message: ONLY_ACTIVE('catalog') }, done);
        });

        // Not allowed

        ['/productOfferingPrice/urn:price:1', '/productSpecification', '/catalog'].forEach((path) => {
            it('should not allow to delete ' + path, function(done) {
                const req = {
                    method: 'DELETE',
                    apiUrl: basepath + path,
                    user: { id: 'test', roles: [] },
                    body: {}
                };

                getDeleteApi().checkPermissions(req, function(err) {
                    expect(err).toEqual({ status: 405, message: INVALID_METHOD });
                    done();
                });
            });
        });

        // Post validation clean up

        const runPostDelete = function(type, body, done, check, isOwner, complianceCache) {
            const api = getDeleteApi(isOwner, complianceCache);
            api.executePostValidation({
                method: 'DELETE',
                status: 204,
                apiUrl: '/catalog/' + type + '/' + body.id,
                user: { id: 'test', partyId: 'test' },
                extraData: { deletedAsset: { type: type, body: body } }
            }, function(err) {
                expect(err).toBe(null);
                check();
                done();
            });
        };

        it('should release the compliance validation of a deleted product spec', function(done) {
            const complianceCache = { release: jasmine.createSpy('release').and.returnValue(Promise.resolve(true)) };

            runPostDelete('product', productBody('Active'), done, () => {
                expect(complianceCache.release).toHaveBeenCalledWith('urn:product:1');
            }, null, complianceCache);
        });

        it('should not fail when the compliance validation of a deleted product spec cannot be released', function(done) {
            const complianceCache = { release: jasmine.createSpy('release').and.returnValue(Promise.reject(new Error('db'))) };

            runPostDelete('product', productBody('Active'), done, () => {
                expect(complianceCache.release).toHaveBeenCalledWith('urn:product:1');
            }, null, complianceCache);
        });

        it('should delete the prices and price plan components of a deleted offering', function(done) {
            const offering = Object.assign(offeringBody('Active'), {
                productOfferingPrice: [{ id: 'urn:price:plan' }, { id: 'urn:price:2' }]
            });

            nock(serverUrl).get('/api/productOfferingPrice')
                .query({ id: 'urn:price:plan,urn:price:2', limit: '2' })
                .reply(200, [
                    { id: 'urn:price:plan', isBundle: true, bundledPopRelationship: [{ id: 'urn:price:comp' }] },
                    { id: 'urn:price:2' }
                ]);
            const deletes = ['urn:price:plan', 'urn:price:2', 'urn:price:comp'].map((id) =>
                nock(serverUrl).delete('/api/productOfferingPrice/' + id).reply(id === 'urn:price:2' ? 500 : 204)
            );

            runPostDelete('offering', offering, done, () => {
                // A failing price deletion does not stop the rest
                deletes.forEach((mock) => expect(mock.isDone()).toBe(true));
            });
        });

        it('should delete the owned root category of a deleted catalog', function(done) {
            const catalog = catalogBody('Active', [{ id: 'urn:category:bridge' }, { id: 'urn:category:system' }]);

            nock(serverUrl).get('/api/category/urn:category:bridge')
                .reply(200, { id: 'urn:category:bridge', isRoot: true, relatedParty: owner });
            nock(serverUrl).get('/api/category/urn:category:system')
                .reply(200, { id: 'urn:category:system', isRoot: true, relatedParty: [{ id: 'operator', role: 'Seller' }] });
            const bridgeDelete = nock(serverUrl).delete('/api/category/urn:category:bridge').reply(204);
            const systemDelete = nock(serverUrl).delete('/api/category/urn:category:system').reply(204);

            runPostDelete('catalog', catalog, done, () => {
                expect(bridgeDelete.isDone()).toBe(true);
                expect(systemDelete.isDone()).toBe(false);
            }, (req, category) => category.relatedParty[0].id === 'test');
        });

        it('should not clean up when the deletion failed', function(done) {
            const complianceCache = { release: jasmine.createSpy('release') };
            const api = getDeleteApi(null, complianceCache);

            api.executePostValidation({
                method: 'DELETE',
                status: 404,
                apiUrl: '/catalog/productSpecification/urn:product:1',
                extraData: { deletedAsset: { type: 'product', body: productBody('Active') } }
            }, function(err) {
                expect(err).toBe(null);
                expect(complianceCache.release).not.toHaveBeenCalled();
                done();
            });
        });
    });


    // OFFERINGS

    var getProductSpecification = function(path) {
        return {
            // the server will be avoided by the SW
            // The catalog server will be used instead
            href: config.endpoints.catalog.host + ':' + config.endpoints.catalog.port + path,
            id: (() => {
                const spl = path.split('/')
                return spl[spl.length-1]
            })()
        };
    };

    var testUpdateProductOffering = function(
        offeringBody,
        productRequestInfo,
        rsModelRequestInfo,
        catalogRequestInfo,
        expectedErrorStatus,
        expectedErrorMsg,
        updated,
        uniqueCategories,
        done,
        partyClient,
        jwt,
        x509Certificate
    ) {
        var checkRoleMethod = jasmine.createSpy();
        checkRoleMethod.and.returnValue(true);

        var defaultErrorMessage = 'Internal Server Error';

        var tmfUtils = {
            isOwner: productRequestInfo.owner ? isOwnerTrue : isOwnerFalse,
            hasOrganizationCountry: realTmfUtils.hasOrganizationCountry,
            isValidStatusTransition: function(firstSt, nextSt) {
                return true;
            }
        };

        var nowStr = '2017-10-06T10:00:00.000Z';
        jasmine.clock().mockDate(new Date(nowStr));

        var updateBody = jasmine.createSpy();

        var utils = {
            validateLoggedIn: validateLoggedOk,
            hasRole: checkRoleMethod,
            updateBody: updateBody
        };

        var rssClient = {
            rssClient: {
                createProvider: function(userInfo, callback) {
                    callback(null);
                },
                retrieveRSModel: function(user, serviceCandidateId, callback) {
                    callback(rsModelRequestInfo.err, rsModelRequestInfo.res);
                }
            }
        };

        var catalogApi = getCatalogApi(
            {},
            tmfUtils,
            utils,
            rssClient,
            null,
            null,
            null,
            partyClient,
            jwt,
            x509Certificate
        );

        // Basic properties
        const userName = 'test';
        const apiBase = '/api'
        const catalogPath = '/catalog/8';
        const offeringPath =  '/productOffering/1';
        const productPath = productRequestInfo.path || '/productSpecification/7';
        const protocol = config.endpoints.catalog.appSsl ? 'https' : 'http';
        const serverUrl = protocol + '://' + config.endpoints.catalog.host + ':' + config.endpoints.catalog.port;

        // HTTP MOCK - OFFERING
        var bodyGetOffering = {
            productSpecification: getProductSpecification(productPath)
        };
        if (productRequestInfo.offeringRelatedParty) {
            bodyGetOffering.relatedParty = productRequestInfo.offeringRelatedParty;
        }

        nock(serverUrl)
            .get(apiBase + offeringPath)
            .reply(200, bodyGetOffering);

        // The mock server that will handle the request when the product is requested
        var role = 'Seller';
        var bodyOk = {
            id: productRequestInfo.id || getProductSpecification(productPath).id,
            relatedParty: productRequestInfo.relatedParty || [{ id: userName, role: role }],
            lifecycleStatus: productRequestInfo.lifecycleStatus,
            attachment: productRequestInfo.attachment || [],
            productSpecCharacteristic: productRequestInfo.productSpecCharacteristic || []
        };
        var bodyGetProduct = productRequestInfo.requestStatus === 200 ? bodyOk : defaultErrorMessage;

        nock(serverUrl)
            .get(apiBase + productPath)
            .times(productRequestInfo.requestCount || 1)
            .reply(productRequestInfo.requestStatus, bodyGetProduct);

        // The mock server that will handle the request when the catalog is requested
        var bodyGetCatalogOk = { lifecycleStatus: catalogRequestInfo.lifecycleStatus };
        var bodyGetCatalog = catalogRequestInfo.requestStatus === 200 ? bodyGetCatalogOk : defaultErrorMessage;

        nock(serverUrl)
            .get(apiBase + catalogPath)
            .reply(catalogRequestInfo.requestStatus, bodyGetCatalog);

        // Call the method
        var req = {
            // If the previous tests works, it can be deducted that PUT, PATCH and DELETE
            // requests are handled in the same way so here we do not need additional tests
            // for the different HTTP verbs.
            method: 'PATCH',
            apiUrl: basepath + catalogPath + offeringPath,
            user: {
                id: userName,
                roles: []
            },
            body: offeringBody
        };

        catalogApi.checkPermissions(req, function(err) {
            if (!expectedErrorStatus && !expectedErrorMsg) {
                expect(err).toBe(null);

                if (updated) {
                    // Valid for field should have been injected
                    var expOff = JSON.parse(offeringBody);

                    expOff.validFor = {
                        startDateTime: nowStr
                    };

                    if (uniqueCategories) {
                        expect(utils.updateBody).toHaveBeenCalledWith(req, {category: uniqueCategories, validFor: {
                            startDateTime: nowStr
                        }, '@schemaLocation': 'https://mylocation.com/offering-schema.json'});
                    }
                    else {
                        expOff['@schemaLocation'] = 'https://mylocation.com/offering-schema.json';
                        expect(utils.updateBody).toHaveBeenCalledWith(req, expOff);
                    }

                } else {
                    expect(utils.updateBody).not.toHaveBeenCalled();
                }
            } else {
                expect(err.status).toBe(expectedErrorStatus);
                expect(err.message).toBe(expectedErrorMsg);
            }

            done();
        });
    };

    it('should allow to update an owned offering', function(done) {
        var productRequestInfo = {
            requestStatus: 200,
            owner: true,
            lifecycleStatus: 'active'
        };

        var catalogRequestInfo = {
            requestStatus: 200,
            lifecycleStatus: 'active'
        };

        testUpdateProductOffering({}, productRequestInfo, null, catalogRequestInfo, null, null, false, null, done);
    });

    it('should filter repeated categories when an offering is updated', function(done) {
        let productRequestInfo = {
            requestStatus: 200,
            owner: true,
            lifecycleStatus: 'active'
        };

        let catalogRequestInfo = {
            requestStatus: 200,
            lifecycleStatus: 'active'
        };

        let category= [{
            "id": "1",
            "href": "urn 1",
        },
        {
            "id": "1",
            "href": "urn 1.",
        },
        {
            "id": "2",
            "href": "urn 2",
        }]
        let newOffering = JSON.stringify({
            category: category
        });

        testUpdateProductOffering(newOffering, productRequestInfo, null, catalogRequestInfo, null, null, true, [category[0], category[2]], done);
    });

    it('should allow to update an owned offering when productSpecification is included but the content does not vary', function(done) {
        var productRequestInfo = {
            requestStatus: 200,
            owner: true,
            lifecycleStatus: 'active',
            path: '/productSpecification/8'
        };

        var catalogRequestInfo = {
            requestStatus: 200,
            lifecycleStatus: 'active'
        };

        var newOffering = JSON.stringify({
            productSpecification: getProductSpecification(productRequestInfo.path)
        });

        testUpdateProductOffering(newOffering, productRequestInfo, null, catalogRequestInfo, null, null, true, null, done);
    });

    it('should not allow to update an owned offering when productSpecification changes', function(done) {
        var productRequestInfo = {
            requestStatus: 200,
            owner: true,
            lifecycleStatus: 'active'
        };

        var catalogRequestInfo = {
            requestStatus: 200,
            lifecycleStatus: 'active'
        };

        testUpdateProductOffering(
            JSON.stringify({ productSpecification: {} }),
            productRequestInfo,
            null,
            catalogRequestInfo,
            403,
            'Field productSpecification cannot be modified',
            false,
            null,
            done
        );
    });

    it('should not allow to update a non-owned offering', function(done) {
        var productRequestInfo = {
            requestStatus: 200,
            owner: false,
            lifecycleStatus: 'active'
        };

        var catalogRequestInfo = {
            requestStatus: 200,
            lifecycleStatus: 'active'
        };
        testUpdateProductOffering(
            {},
            productRequestInfo,
            null,
            catalogRequestInfo,
            403,
            UPDATE_OFFERING_WITH_NON_OWNED_PRODUCT,
            false,
            null,
            done
        );
    });

    it('should not allow to update an offering when the attached product cannot be retrieved', function(done) {
        var productRequestInfo = {
            requestStatus: 500,
            owner: true, // It does not matter
            lifecycleStatus: 'active'
        };

        var catalogRequestInfo = {
            requestStatus: 200,
            lifecycleStatus: 'active'
        };

        testUpdateProductOffering({}, productRequestInfo, null, catalogRequestInfo, 422, INVALID_PRODUCT, false, null, done);
    });

    it('should allow to change the status of an offering to launched when product and catalog are launched', function(done) {
        var offeringBody = JSON.stringify({
            lifecycleStatus: 'launched'
        });

        var productRequestInfo = {
            requestStatus: 200,
            owner: true,
            lifecycleStatus: 'launched'
        };

        var catalogRequestInfo = {
            requestStatus: 200,
            lifecycleStatus: 'launched'
        };
        testUpdateProductOffering(offeringBody, productRequestInfo, null, catalogRequestInfo, null, null, true, null, done);
    });

    it('should not allow to update offerings when the body is not a valid JSON', function(done) {
        testUpdateProductOffering('{ TEST', {}, null, {}, 400, INVALID_JSON, false, null, done);
    });

    it('should not allow to launch an offering when the catalog is active', function(done) {
        var offeringBody = JSON.stringify({
            lifecycleStatus: 'launched'
        });

        var productRequestInfo = {
            requestStatus: 200,
            owner: true,
            lifecycleStatus: 'launched'
        };

        var catalogRequestInfo = {
            requestStatus: 200,
            lifecycleStatus: 'active'
        };

        testUpdateProductOffering(
            offeringBody,
            productRequestInfo,
            null,
            catalogRequestInfo,
            400,
            'Offerings can only be ' + 'launched when the attached catalog is also launched',
            false,
            null,
            done
        );
    });

    it('should not allow to launch an offering when the product is active', function(done) {
        var offeringBody = JSON.stringify({
            lifecycleStatus: 'launched'
        });

        var productRequestInfo = {
            requestStatus: 200,
            owner: true,
            lifecycleStatus: 'active'
        };

        var catalogRequestInfo = {
            requestStatus: 200,
            lifecycleStatus: 'launched'
        };

        testUpdateProductOffering(
            offeringBody,
            productRequestInfo,
            null,
            catalogRequestInfo,
            400,
            'Offerings can only be ' + 'launched when the attached product is also launched',
            false,
            null,
            done
        );
    });

    it('should allow to launch an offering when launchValidationEnabled is true and conditions are met', function(done) {
        config.launchValidationEnabled = true;
        const organizationId = 'urn:ngsi-ld:organization:launch-ready';
        const productSpecId = '7';
        const complianceVerifier = buildComplianceVerifier(productSpecId);

        var offeringBody = JSON.stringify({
            lifecycleStatus: 'launched'
        });

        var productRequestInfo = {
            requestStatus: 200,
            requestCount: 2,
            id: productSpecId,
            owner: true,
            lifecycleStatus: 'launched',
            offeringRelatedParty: [{ id: organizationId, role: 'Seller', '@referredType': 'Organization' }],
            attachment: [{ name: 'Profile Picture', attachmentType: 'image/png', url: 'https://example.com/image.png' }],
            productSpecCharacteristic: [{
                name: 'Compliance:VC',
                productSpecCharacteristicValue: [{ value: 'signed-compliance-credential' }]
            }]
        };

        var catalogRequestInfo = {
            requestStatus: 200,
            lifecycleStatus: 'launched'
        };

        const getOrganization = jasmine.createSpy('getOrganization').and.returnValue(Promise.resolve({
            body: {
                status: 'validated',
                partyCharacteristic: [{ name: 'country', value: 'BE' }]
            }
        }));

        testUpdateProductOffering(
            offeringBody,
            productRequestInfo,
            null,
            catalogRequestInfo,
            null,
            null,
            true,
            null,
            function() {
                expect(getOrganization).toHaveBeenCalledWith(organizationId);
                expect(complianceVerifier.jwt.verify).toHaveBeenCalledWith(
                    'signed-compliance-credential',
                    COMPLIANCE_CERTIFICATE_PEM,
                    jasmine.objectContaining({ algorithms: ['RS256'] })
                );
                config.launchValidationEnabled = false;
                done();
            },
            { getOrganization: getOrganization },
            complianceVerifier.jwt,
            complianceVerifier.x509Certificate
        );
    });

    it('should reject launching an offering created by an initialized organization', function(done) {
        config.launchValidationEnabled = true;
        const organizationId = 'urn:ngsi-ld:organization:initialized';
        var offeringBody = JSON.stringify({ lifecycleStatus: 'launched' });
        var productRequestInfo = {
            requestStatus: 200,
            owner: true,
            lifecycleStatus: 'launched',
            offeringRelatedParty: [{ id: organizationId, role: 'Seller', '@referredType': 'Organization' }],
            attachment: [{ name: 'Profile Picture', attachmentType: 'image/png', url: 'https://example.com/image.png' }]
        };
        var catalogRequestInfo = {
            requestStatus: 200,
            lifecycleStatus: 'launched'
        };
        const getOrganization = jasmine.createSpy('getOrganization').and.returnValue(Promise.resolve({
            body: {
                status: 'Initialized',
                partyCharacteristic: [{ name: 'country', value: 'BE' }]
            }
        }));

        testUpdateProductOffering(
            offeringBody,
            productRequestInfo,
            null,
            catalogRequestInfo,
            403,
            'The product offering does not meet the requirements to be launched',
            false,
            null,
            function() {
                config.launchValidationEnabled = false;
                done();
            },
            { getOrganization: getOrganization }
        );
    });

    // PRODUCTS & CATALOGS

    var previousProductBody = {
        relatedParty: [
            {
                id: 'exmaple1',
                href: 'http://localhost:8000/example1',
                role: 'Seller'
            },
            {
                id: 'exmaple2',
                href: 'http://localhost:8000/example2',
                role: 'seller'
            }
        ]
    };

    var testChangeProductSpec = function(
        assetPath,
        offeringsPath,
        previousAssetBody,
        assetBody,
        offeringsInfo,
        errorStatus,
        errorMsg,
        done,
        storeClient,
        launched,
        queryRef,
        launchError,
        launchApiError,
        vNameF,
        vDescrF
    ) {
        var checkRoleMethod = jasmine.createSpy();
        checkRoleMethod.and.returnValue(true);

        var defaultErrorMessage = 'Internal Server Error';

        var tmfUtils = {
            isOwner: function() {
                return true;
            },
            validateNameField: vNameF ? () => vNameF : () => null,
            validateDescriptionField: vDescrF ? () => vDescrF : () => null,
            isValidStatusTransition: function(firstSt, nextSt) {
                return true;
            }
        };
        if(launched !== undefined && launched !== null){
            tmfUtils.haveSameStatus = (function() {
                // if launched is false, all method calls except the first one are false
                let callCount = 0
                return function(){
                    if (launched){
                        return launched
                    }
                    return !(callCount++ === launchError)
                }
            })()
        }
        let serviceParam = null
        let resourceParam = null
        if (!!queryRef){
            tmfUtils.refsToQuery = () => queryRef
            const serv_prt = config.endpoints.service.appSsl ? 'https' : 'http';
            const serv_url = serv_prt+ '://' + config.endpoints.service.host + ':' + config.endpoints.service.port;
            const res_prt = config.endpoints.resource.appSsl ? 'https' : 'http';
            const res_url = res_prt+ '://' + config.endpoints.resource.host + ':' + config.endpoints.resource.port;

            const serviceStatus = (launchApiError !== serviceLaunchFail)? 200 : 500
            previousAssetBody.serviceSpecification.push(queryRef) //not important, but it needs to be filled with smth
            serviceParam = nock(serv_url).get('/api/serviceSpecification').query({id: queryRef, fields: 'lifecycleStatus'}).reply(serviceStatus, [])

            if (launchError !== serviceLaunchFail && launchApiError !== serviceLaunchFail){
                previousAssetBody.resourceSpecification.push(queryRef)
                const resourceStatus = (launchApiError !== resourceLaunchFail)? 200 : 500

                resourceParam = nock(res_url).get('/api/resourceSpecification').query({id: queryRef, fields: 'lifecycleStatus'}).reply(resourceStatus, [])
            }
        }

        var utils = {
            validateLoggedIn: validateLoggedOk,
            hasRole: checkRoleMethod
        };

        var store = {};
        if (storeClient) {
            store = storeClient;
        }

        
        // Basic properties
        var userName = 'test';
        var protocol = config.endpoints.catalog.appSsl ? 'https' : 'http';
        var serverUrl = protocol + '://' + config.endpoints.catalog.host + ':' + config.endpoints.catalog.port;
        const apiPath = '/api';
        
        // The service will check that the user is the owner of the offering by making a request
        // to the API. However, a body is not required since the function isOwner has been set up
        // to return always true.
        nock(serverUrl)
        .get(apiPath + assetPath)
        .reply(200, previousAssetBody);
        
        if (!offeringsInfo) {
            offeringsInfo = {
                requestStatus: 500
            };
        }
        // The service that all the offerings are in a valid state to complete the status change
        var bodyGetOfferings = offeringsInfo.requestStatus === 200 ? offeringsInfo.offerings : defaultErrorMessage;
        var catalogApi = getCatalogApi(store, tmfUtils, utils, null, { 
            search: function(index, query){ return Promise.resolve(offeringsInfo.offerings)}
        });
        nock(serverUrl)
            .get(apiPath + offeringsPath)
            .reply(offeringsInfo.requestStatus, bodyGetOfferings);
        // Call the method
        var req = {
            // If the previous tests works, it can be deducted that PUT, PATCH and DELETE
            // requests are handled in the same way so here we do not need additional tests
            // for the different HTTP verbs.
            method: 'PATCH',
            apiUrl: basepath + assetPath,
            user: {
                id: userName,
                roles: [{ name: config.roles.seller }]
            },
            body: assetBody
        };

        catalogApi.checkPermissions(req, function(err) {
            if (serviceParam !== null){
                serviceParam.done()
            }
            if(resourceParam !== null){
                resourceParam.done()
            }
            if (errorStatus && errorMsg) {
                expect(err).not.toBe(null);
                expect(err.status).toBe(errorStatus);
                expect(err.message).toBe(errorMsg);
            } else {
                expect(err).toBe(null);
            }

            done();
        });
    };

    // PRODUCTS

    var testUpdateProductSpec = function(productBody, offeringsInfo, errorStatus, errorMsg, done, status, launched, queryRef, launchError, launchApiError, vNameF, vDescrF) {
        var productId = '7';
        var productPath = '/productSpecification/' + productId;
        var offeringsPath = '/productOffering?productSpecification.id=' + productId;

        var bodyStatus = 'Active';

        if (status) {
            bodyStatus = status;
        }

        var prevBody = {
            id: productId,
            lifecycleStatus: bodyStatus,
            relatedParty: previousProductBody.relatedParty,
            validFor: {},
            serviceSpecification: [],
            resourceSpecification: [],
            productSpecCharacteristic: [{
                id: 'characteristic-1',
                name: 'Existing characteristic'
            }]
        };
        testChangeProductSpec(
            productPath,
            offeringsPath,
            prevBody,
            productBody,
            offeringsInfo,
            errorStatus,
            errorMsg,
            done,
            null,
            launched,
            queryRef,
            launchError,
            launchApiError,
            vNameF,
            vDescrF
        );
    };

    const testComplianceCredentialUpdate = function(previousCharacteristics, newCharacteristics, errorStatus, errorMsg, done) {
        const productId = '7';
        const productPath = '/productSpecification/' + productId;
        const offeringsPath = '/productOffering?productSpecification.id=' + productId;
        const previousBody = {
            id: productId,
            lifecycleStatus: 'Active',
            relatedParty: previousProductBody.relatedParty,
            validFor: {},
            serviceSpecification: [],
            resourceSpecification: [],
            productSpecCharacteristic: previousCharacteristics
        };

        testChangeProductSpec(
            productPath,
            offeringsPath,
            previousBody,
            JSON.stringify({ productSpecCharacteristic: newCharacteristics }),
            { requestStatus: 200, offerings: [] },
            errorStatus,
            errorMsg,
            done
        );
    };

    it('should not allow sellers to add Compliance:VC to a product specification', function(done) {
        const existingCharacteristic = { id: 'characteristic-1', name: 'Existing characteristic' };
        testComplianceCredentialUpdate(
            [existingCharacteristic],
            [existingCharacteristic, {
                id: 'compliance-characteristic',
                name: 'Compliance:VC',
                productSpecCharacteristicValue: [{ value: 'forged-token' }]
            }],
            422,
            INVALID_PRODUCT_CHARACTERISTICS,
            done
        );
    });

    it('should allow sellers to preserve an existing Compliance:VC unchanged', function(done) {
        const existingCredential = {
            id: 'compliance-characteristic',
            name: 'Compliance:VC',
            productSpecCharacteristicValue: [{ value: 'issued-token' }]
        };

        testComplianceCredentialUpdate(
            [existingCredential],
            [existingCredential],
            null,
            null,
            done
        );
    });

    it('should not allow to retire a product when the body is invalid', function(done) {
        var productBody = "{'lifecycleStatus': retired}";

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateProductSpec(productBody, offeringsInfo, 400, INVALID_JSON, done);
    });

    it('should allow to update a product if the body does not contains cycle information', function(done) {
        var productBody = JSON.stringify({name: ''});

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateProductSpec(productBody, offeringsInfo, null, null, done);
    });

    it('should allow to remove product characteristics from an active product specification', function(done) {
        var productBody = JSON.stringify({
            productSpecCharacteristic: []
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateProductSpec(productBody, offeringsInfo, null, null, done);
    });

    it('should not allow to remove product characteristics from a launched product specification', function(done) {
        var productBody = JSON.stringify({
            productSpecCharacteristic: []
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateProductSpec(productBody, offeringsInfo, 422, INVALID_CHARACTERISTIC_REMOVAL, done, 'Launched');
    });

    it('should not allow to update a product if the tmfUtils returns a errorMessage when name is set', function(done) {
        var productBody = JSON.stringify({name: ''});

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateProductSpec(productBody, offeringsInfo, 422, 'error', done, null, null, null, null, null, 'error', null);
    });

    it('should not allow to update a product if the body modifies the original relatedParty', function(done) {
        var productBody = JSON.stringify({
            relatedParty: [
                {
                    id: 'wrong',
                    href: previousProductBody.relatedParty[0].href,
                    owner: previousProductBody.relatedParty[0].role
                },
                previousProductBody.relatedParty[1]
            ]
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateProductSpec(productBody, offeringsInfo, 409, INVALID_RELATED_PARTY, done);
    });

    [null, false, 0, '', true, 1, 'invalid', {}, []].forEach(function(relatedParty) {
        it('should reject a product PATCH with relatedParty set to ' + JSON.stringify(relatedParty), function(done) {
            testUpdateProductSpec(
                JSON.stringify({ relatedParty: relatedParty }),
                { requestStatus: 200, offerings: [] },
                409,
                INVALID_RELATED_PARTY,
                done
            );
        });
    });

    it('should allow a product PATCH that omits relatedParty', function(done) {
        testUpdateProductSpec(
            JSON.stringify({ description: 'Updated description' }),
            { requestStatus: 200, offerings: [] },
            null,
            null,
            done
        );
    });

    it('should allow to update a product if the body does not modify the original relatedParty', function(done) {
        var productBody = JSON.stringify({
            relatedParty: [previousProductBody.relatedParty[1], previousProductBody.relatedParty[0]]
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateProductSpec(productBody, offeringsInfo, null, null, done);
    });

    it('should allow launch a product spec', function(done) {
        var productBody = JSON.stringify({
            lifecycleStatus: 'launched'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateProductSpec(productBody, offeringsInfo, null, null, done, null, true, 'n1,n2');
    });

    it('should not allow launch a product spec when resource specs do not have the same status as their parent', function(done) {
        var productBody = JSON.stringify({
            lifecycleStatus: 'launched'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateProductSpec(productBody, offeringsInfo, 409, INVALID_R_LAUNCH, done, null, false, 'n1,n2', resourceLaunchFail);
    });

    it('should not allow launch a product spec when service specs do not have the same status as their parent', function(done) {
        var productBody = JSON.stringify({
            lifecycleStatus: 'launched'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateProductSpec(productBody, offeringsInfo, 409, INVALID_S_LAUNCH, done, null, false, 'n1,n2', serviceLaunchFail);
    });

    it('should not allow launch a product spec when resource spec API fails retrieving data', function(done) {
        var productBody = JSON.stringify({
            lifecycleStatus: 'launched'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateProductSpec(productBody, offeringsInfo, 400, INVALID_R_API, done, null, false, 'n1,n2', null, resourceLaunchFail);
    });

    it('should not allow launch a product spec when service spec API fails retrieving data', function(done) {
        var productBody = JSON.stringify({
            lifecycleStatus: 'launched'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateProductSpec(productBody, offeringsInfo, 400, INVALID_S_API, done, null, false, 'n1,n2', null, serviceLaunchFail);
    });

    // Retire

    it('should allow to retire a product when there are no attached offerings', function(done) {
        const productBody = JSON.stringify({
            lifecycleStatus: 'retired'
        });

        const offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateProductSpec(productBody, offeringsInfo, null, null, done);
    });

    it('should allow to retire a product when there is one attached offering with retired status', function(done) {
        var productBody = JSON.stringify({
            lifecycleStatus: 'retired'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    lifecycleStatus: 'ReTiReD'
                }
            ]
        };

        testUpdateProductSpec(productBody, offeringsInfo, null, null, done);
    });

    it('should allow to retire a product when there is one attached offering with obsolete status', function(done) {
        var productBody = JSON.stringify({
            lifecycleStatus: 'retired'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    lifecycleStatus: 'ObSoLeTe'
                }
            ]
        };

        testUpdateProductSpec(productBody, offeringsInfo, null, null, done);
    });

    it('should not allow to retire a product when there is one attached offering with active status', function(done) {
        var productBody = JSON.stringify({
            lifecycleStatus: 'retired'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    lifecycleStatus: 'AcTIve'
                }
            ]
        };

        testUpdateProductSpec(productBody, offeringsInfo, 400, OFFERS_NOT_RETIRED_PRODUCT, done);
    });

    it('should allow to retire a product when there are two attached offerings - one retired and one obsolete', function(done) {
        var productBody = JSON.stringify({
            lifecycleStatus: 'retired'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    lifecycleStatus: 'ObSoLEte'
                },
                {
                    lifecycleStatus: 'RetiReD'
                }
            ]
        };

        testUpdateProductSpec(productBody, offeringsInfo, null, null, done);
    });

    it('should not allow to retire a product when there is at least one attached offering with launched status', function(done) {
        var productBody = JSON.stringify({
            lifecycleStatus: 'retired'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    lifecycleStatus: 'retired'
                },
                {
                    lifecycleStatus: 'launched'
                }
            ]
        };

        testUpdateProductSpec(productBody, offeringsInfo, 400, OFFERS_NOT_RETIRED_PRODUCT, done);
    });

    it('should not allow to retire a product if the attached offerings cannot be retrieved', function(done) {
        var productBody = JSON.stringify({
            lifecycleStatus: 'retired'
        });

        var offeringsInfo = {
            requestStatus: 404,
            offerings: []
        };

        testUpdateProductSpec(productBody, offeringsInfo, 500, OFFERINGS_NOT_RETRIEVED, done);
    });

    // Make obsolete

    it('should allow to make a product obsolete when there are no attached offerings', function(done) {
        var productBody = JSON.stringify({
            lifecycleStatus: 'obsolete'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateProductSpec(productBody, offeringsInfo, null, null, done);
    });

    it('should allow to make a product obsolete when there is one attached offering with obsolete status', function(done) {
        var productBody = JSON.stringify({
            lifecycleStatus: 'obsolete'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    lifecycleStatus: 'ObSoLeTE'
                }
            ]
        };

        testUpdateProductSpec(productBody, offeringsInfo, null, null, done);
    });

    it('should not allow to make a product obsolete when there is one attached offering with retired status', function(done) {
        var productBody = JSON.stringify({
            lifecycleStatus: 'obsolete'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    lifecycleStatus: 'retired'
                }
            ]
        };

        testUpdateProductSpec(productBody, offeringsInfo, 400, OFFERS_NOT_OBSOLETE_PRODUCT, done);
    });

    it('should allow to make a product obsolete when there are two attached obsolete offerings', function(done) {
        var productBody = JSON.stringify({
            lifecycleStatus: 'obsolete'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    lifecycleStatus: 'ObSoLEte'
                },
                {
                    lifecycleStatus: 'obsolete'
                }
            ]
        };

        testUpdateProductSpec(productBody, offeringsInfo, null, null, done);
    });

    it('should not allow to make a product obsolete when there is at least one attached offering with retired status', function(done) {
        var productBody = JSON.stringify({
            lifecycleStatus: 'ObsOletE'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    lifecycleStatus: 'retired'
                },
                {
                    lifecycleStatus: 'obsolete'
                }
            ]
        };

        testUpdateProductSpec(productBody, offeringsInfo, 400, OFFERS_NOT_OBSOLETE_PRODUCT, done);
    });

    it('should not allow to make a product obsolete if the attached offerings cannot be retrieved', function(done) {
        var productBody = JSON.stringify({
            lifecycleStatus: 'obsolete'
        });

        var offeringsInfo = {
            requestStatus: 404,
            offerings: []
        };

        testUpdateProductSpec(productBody, offeringsInfo, 500, OFFERINGS_NOT_RETRIEVED, done);
    });

    describe('Product version and characteristic updates', function() {
        const previous = {
            id: '7', version: '1.0', lifecycleStatus: 'Active', validFor: {},
            productSpecCharacteristic: [
                { name: 'media type', productSpecCharacteristicValue: [{ value: 'JSON' }] },
                { name: 'asset type', productSpecCharacteristicValue: [{ value: 'example' }] },
                { name: 'location', productSpecCharacteristicValue: [{ value: 'http://example.org' }] },
                { name: 'Color', productSpecCharacteristicValue: [{ value: 'blue' }] }
            ]
        };
        const updatedCharacteristics = [
            { name: 'media type', productSpecCharacteristicValue: [{ value: 'XML' }] },
            { name: 'asset type', productSpecCharacteristicValue: [{ value: 'changed' }] },
            { name: 'location', productSpecCharacteristicValue: [{ value: 'http://changed.example.org' }] },
            { name: 'Color', productSpecCharacteristicValue: [{ value: 'red' }] }
        ];
        [
            { version: '1.1' },
            { version: '1.1', productSpecCharacteristic: updatedCharacteristics },
            { version: '1.0', productSpecCharacteristic: updatedCharacteristics },
            { productSpecCharacteristic: updatedCharacteristics },
            { productSpecCharacteristic: [{ name: 'Color', productSpecCharacteristicValue: [{ value: 'green' }] }] },
            { productSpecCharacteristic: [] },
            { description: 'Ordinary update' }
        ].forEach((patch) => {
            it('uses update validation for ' + JSON.stringify(patch), function(done) {
                const updateProduct = jasmine.createSpy('updateProduct').and.callFake((body, user, callback) =>
                    callback(null, { status: 200 }));
                testChangeProductSpec('/productSpecification/7', '/productOffering?productSpecification.id=7',
                    previous, JSON.stringify(patch), null, null, null, () => {
                        expect(updateProduct.calls.count()).toBe(1);
                        expect(updateProduct).toHaveBeenCalledWith(
                            Object.assign({}, previous, patch),
                            { id: 'test', roles: [{ name: config.roles.seller }] }, jasmine.any(Function));
                        done();
                    }, { storeClient: { updateProduct: updateProduct } });
            });
        });
    });

    // Bundles
    var testUpdateBundle = function(bundles, offeringsInfo, errorStatus, errorMsg, done) {
        var body = mockBundles(bundles);
        testUpdateProductSpec(JSON.stringify(body), offeringsInfo, errorStatus, errorMsg, done);
    };

    it('should allow to update bundles when all products specs are single and owned by the user', function(done) {
        var bundles = [
            {
                id: '1',
                status: 200,
                body: {
                    id: '1',
                    isBundle: false,
                    lifecycleStatus: 'Active'
                }
            },
            {
                id: '2',
                status: 200,
                body: {
                    id: '2',
                    isBundle: false,
                    lifecycleStatus: 'Active'
                }
            }
        ];

        testUpdateBundle(bundles, null, null, null, done);
    });

    it('should not allow to update bundles when less than two bundle products have been included', function(done) {
        testUpdateBundle([], null, 422, MISSING_BUNDLE_PRODUCTS, done);
    });

    it('should not allow to update bundles when the bundle info does not contain an href field', function(done) {
        var bundles = [
            {
                
                status: 200,
                body: null
            },
            {}
        ];

        testUpdateBundle(bundles, null, 422, MISSING_HREF_BUNDLE_INFO, done);
    });

    it('should not allow to update bundles when one of the included bundled products does not exists', function(done) {
        var bundles = [
            {
                id: '1',
                status: 200,
                body: {
                    id: '1',
                    isBundle: false,
                    lifecycleStatus: 'Active'
                }
            },
            {
                id: '2',
                status: 404,
                body: {}
            }
        ];

        testUpdateBundle(bundles, null, 422, INVALID_PRODUCT, done);
    });

    it('should not allow to update bundles when one of the bundled products is also a bundle', function(done) {
        var bundles = [
            {
                id: '1',
                status: 200,
                body: {
                    id: '1',
                    isBundle: true
                }
            },
            {
                id: '2',
                status: 200,
                body: {
                    id: '2',
                    isBundle: false,
                    lifecycleStatus: 'Active'
                }
            }
        ];

        testUpdateBundle(bundles, null, 422, BUNDLE_INSIDE_BUNDLE, done);
    });

    it('should not allow to update bundles with product specs that are not active or launched', function(done) {
        var bundles = [
            {
                id: '1',
                status: 200,
                body: {
                    id: '1',
                    isBundle: false,
                    lifecycleStatus: 'Active'
                }
            },
            {
                id: '2',
                status: 200,
                body: {
                    id: '2',
                    isBundle: false,
                    lifecycleStatus: 'Retired'
                }
            }
        ];

        testUpdateBundle(bundles, null, 422, INVALID_BUNDLED_PRODUCT_STATUS, done);
    });

    it('should not allow to update bundle info when the product is not in Active state', function(done) {
        var bundles = [
            {
                id: '1',
                status: 200,
                body: {
                    id: '1',
                    isBundle: false,
                    lifecycleStatus: 'Active'
                }
            },
            {
                id: '2',
                status: 200,
                body: {
                    id: '2',
                    isBundle: false,
                    lifecycleStatus: 'Active'
                }
            }
        ];

        var body = mockBundles(bundles);
        testUpdateProductSpec(JSON.stringify(body), null, 422, INVALID_BUNDLE_STATUS, done, 'Launched');
    });

    // CATALOGS

    var testUpdateCatalog = function(catalogBody, offeringsInfo, errorStatus, errorMsg, done, vNameF, vDescrF) {
        var catalogPath = '/api/catalog/7';
        var offeringsPath = '/api/productOffering';

        var prevBody = {
            validFor: {
                startDateTime: '2017-10-12T10:00:08'
            },
            relatedParty: previousProductBody.relatedParty
        };

        testChangeProductSpec(
            catalogPath,
            offeringsPath,
            prevBody,
            catalogBody,
            offeringsInfo,
            errorStatus,
            errorMsg,
            done,
            null,
            null,
            null,
            null,
            null,
            vNameF,
            vDescrF
        );
    };

    var testUpdateCatalogWithOfferings = function(catalogBody, offeringsInfo, errorStatus, errorMsg, done) {
        var catalogPath = '/catalog/7';
        // Offerings are retrieved from the backend through the catalog categories
        var offeringsPath = '/productOffering?category=urn:category:7&fields=lifecycleStatus&offset=0&limit=100';
        var prevBody = {
            validFor: {
                startDateTime: '2017-10-12T10:00:08'
            },
            category: [{ id: 'urn:category:7' }],
            relatedParty: previousProductBody.relatedParty
        };

        testChangeProductSpec(
            catalogPath,
            offeringsPath,
            prevBody,
            catalogBody,
            offeringsInfo,
            errorStatus,
            errorMsg,
            done
        );
    };

    it('should not allow to retire a catalog when the body is invalid', function(done) {
        var catalogBody = "{'lifecycleStatus': retired}";

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateCatalog(catalogBody, offeringsInfo, 400, INVALID_JSON, done);
    });

    it('should allow to update a catalog if the body does not contains cycle information', function(done) {
        var catalogBody = {};

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateCatalog(catalogBody, offeringsInfo, null, null, done);
    });

    it('should check the full name when renaming a catalog to a name with an apostrophe', function(done) {
        const name = "Nathan's Bakery";
        const lookup = nock(SERVER).get('/api/catalog').query({ name }).reply(200, []);
        testUpdateCatalog(JSON.stringify({ name }), null, null, null, function() {
            expect(lookup.isDone()).toBe(true);
            done();
        });
    });

    it('should reject renaming a catalog to a taken name with an apostrophe', function(done) {
        const name = "Nathan's Bakery";
        nock(SERVER).get('/api/catalog').query({ name }).reply(200, [{ id: '8', name }]);
        testUpdateCatalog(JSON.stringify({ name }), null, 409, CATALOG_EXISTS, done);
    });

    it('should not allow to update a catalog if the name validator fails', function(done) {
        var catalogBody = JSON.stringify({
            name: 'a'.repeat(101),
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateCatalog(catalogBody, offeringsInfo, 422, 'error', done, 'error', null);
    });

    it('should not allow to update a catalog if the description validator fails', function(done) {
        var catalogBody = JSON.stringify({
            name: 'long',
            description: 'a'.repeat(100001)
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateCatalog(catalogBody, offeringsInfo, 422, 'descr long', done, null, 'descr long');
    });

    it('should not allow to update a catalog if the body modifies the original relatedParty', function(done) {
        var catalogBody = JSON.stringify({
            relatedParty: [
                {
                    id: 'wrong',
                    href: previousProductBody.relatedParty[0].href,
                    owner: previousProductBody.relatedParty[0].role
                },
                previousProductBody.relatedParty[1]
            ]
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateCatalog(catalogBody, offeringsInfo, 409, INVALID_RELATED_PARTY, done);
    });

    [null, false, 0, '', true, 1, 'invalid', {}, []].forEach(function(relatedParty) {
        it('should reject a catalog PATCH with relatedParty set to ' + JSON.stringify(relatedParty), function(done) {
            testUpdateCatalog(
                JSON.stringify({ relatedParty: relatedParty }),
                { requestStatus: 200, offerings: [] },
                409,
                INVALID_RELATED_PARTY,
                done
            );
        });
    });

    it('should allow a catalog PATCH that omits relatedParty', function(done) {
        testUpdateCatalog(
            JSON.stringify({ description: 'Updated description' }),
            { requestStatus: 200, offerings: [] },
            null,
            null,
            done
        );
    });

    it('should allow to update a catalog if the body does not modifie the original relatedParty', function(done) {
        var catalogBody = JSON.stringify({
            relatedParty: [previousProductBody.relatedParty[1], previousProductBody.relatedParty[0]]
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateCatalog(catalogBody, offeringsInfo, null, null, done);
    });

    it('should allow launch a catalog', function(done) {
        var catalogBody = JSON.stringify({
            lifecycleStatus: 'launched'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    lifecycleStatus: 'active'
                }
            ]
        };

        testUpdateCatalog(catalogBody, offeringsInfo, null, null, done);
    });

    // Retire

    it('should allow to retire a catalog when there are no attached offerings', function(done) {
        var catalogBody = JSON.stringify({
            lifecycleStatus: 'retired'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateCatalog(catalogBody, offeringsInfo, null, null, done);
    });

    it('should allow to retire a catalog when there is one attached offering with retired status', function(done) {
        var catalogBody = JSON.stringify({
            lifecycleStatus: 'retired'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    id: 7,
                    lifecycleStatus: 'ReTiReD'
                }
            ]
        };

        testUpdateCatalogWithOfferings(catalogBody, offeringsInfo, null, null, done);
    });

    it('should allow to retire a catalog when there is one attached offering with obsolete status', function(done) {
        var catalogBody = JSON.stringify({
            lifecycleStatus: 'retired'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    id: 7,
                    lifecycleStatus: 'ObSoLeTe'
                }
            ]
        };

        testUpdateCatalogWithOfferings(catalogBody, offeringsInfo, null, null, done);
    });

    it('should not allow to retire a catalog when there is one attached offering with active status', function(done) {
        var catalogBody = JSON.stringify({
            lifecycleStatus: 'retired'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    id: 7,
                    lifecycleStatus: 'AcTIve'
                }
            ]
        };

        testUpdateCatalogWithOfferings(catalogBody, offeringsInfo, 400, OFFERS_NOT_RETIRED_CATALOG, done);
    });

    it('should allow to retire a catalog when there are two attached offerings - one retired and one obsolete', function(done) {
        var catalogBody = JSON.stringify({
            lifecycleStatus: 'retired'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    id: 7,
                    lifecycleStatus: 'ObSoLEte'
                },
                {
                    id: 8,
                    lifecycleStatus: 'RetiReD'
                }
            ]
        };

        testUpdateCatalogWithOfferings(catalogBody, offeringsInfo, null, null, done);
    });

    it('should not allow to retire a catalog when there is at least one attached offering with launched status', function(done) {
        var catalogBody = JSON.stringify({
            lifecycleStatus: 'retired'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    id: 8,
                    lifecycleStatus: 'retired'
                },
                {
                    id: 9,
                    lifecycleStatus: 'launched'
                }
            ]
        };

        testUpdateCatalogWithOfferings(catalogBody, offeringsInfo, 400, OFFERS_NOT_RETIRED_CATALOG, done);
    });

    it('should not allow to retire a catalog when its offerings cannot be retrieved', function(done) {
        var catalogBody = JSON.stringify({
            lifecycleStatus: 'retired'
        });

        var offeringsInfo = {
            requestStatus: 500,
            offerings: []
        };

        testUpdateCatalogWithOfferings(catalogBody, offeringsInfo, 500, OFFERINGS_NOT_RETRIEVED, done);
    });

    it('should check all the pages of catalog offerings when retiring a catalog', function(done) {
        var protocol = config.endpoints.catalog.appSsl ? 'https' : 'http';
        var serverUrl = protocol + '://' + config.endpoints.catalog.host + ':' + config.endpoints.catalog.port;
        var firstPage = [];

        for (let i = 0; i < 100; i++) {
            firstPage.push({ id: 'urn:offering:' + i, lifecycleStatus: 'Retired' });
        }

        nock(serverUrl).get('/api/catalog/7').reply(200, {
            id: '7',
            validFor: { startDateTime: '2017-10-12T10:00:08' },
            category: [{ id: 'urn:category:7' }],
            relatedParty: previousProductBody.relatedParty
        });
        var firstPageMock = nock(serverUrl).get('/api/productOffering')
            .query({ category: 'urn:category:7', fields: 'lifecycleStatus', offset: '0', limit: '100' })
            .reply(200, firstPage);
        var secondPageMock = nock(serverUrl).get('/api/productOffering')
            .query({ category: 'urn:category:7', fields: 'lifecycleStatus', offset: '100', limit: '100' })
            .reply(200, [{ id: 'urn:offering:100', lifecycleStatus: 'Launched' }]);

        var tmfUtils = {
            isOwner: () => true,
            validateNameField: () => null,
            validateDescriptionField: () => null,
            isValidStatusTransition: () => true
        };
        var catalogApi = getCatalogApi({}, tmfUtils, { validateLoggedIn: validateLoggedOk, hasRole: () => true });

        catalogApi.checkPermissions({
            method: 'PATCH',
            apiUrl: basepath + '/catalog/7',
            user: { id: 'test', roles: [{ name: config.roles.seller }] },
            body: JSON.stringify({ lifecycleStatus: 'retired' })
        }, function(err) {
            expect(firstPageMock.isDone()).toBe(true);
            expect(secondPageMock.isDone()).toBe(true);
            expect(err).toEqual({ status: 400, message: OFFERS_NOT_RETIRED_CATALOG });
            done();
        });
    });

    // it('should not allow to retire a catalog if the attached offerings cannot be retrieved', function(done) {
    // 	var catalogBody = JSON.stringify({
    // 		lifecycleStatus: 'retired'
    // 	});

    // 	var offeringsInfo = {
    // 		requestStatus: 404,
    // 		offerings: []
    // 	};

    // 	testChangeCatalogStatus(catalogBody, offeringsInfo, 500, OFFERINGS_NOT_RETRIEVED, done);
    // });

    // Make obsolete

    it('should allow to make a catalog obsolete when there are no attached offerings', function(done) {
        var catalogBody = JSON.stringify({
            lifecycleStatus: 'obsolete'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: []
        };

        testUpdateCatalog(catalogBody, offeringsInfo, null, null, done);
    });

    it('should allow to make a catalog obsolete when there is one attached offering with obsolete status', function(done) {
        var catalogBody = JSON.stringify({
            lifecycleStatus: 'obsolete'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    id: 7, 
                    lifecycleStatus: 'ObSoLeTE'
                }
            ]
        };

        testUpdateCatalogWithOfferings(catalogBody, offeringsInfo, null, null, done);
    });

    it('should not allow to make a catalog obsolete when there is one attached offering with retired status', function(done) {
        var catalogBody = JSON.stringify({
            lifecycleStatus: 'obsolete'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    id: 7, 
                    lifecycleStatus: 'retired'
                }
            ]
        };

        testUpdateCatalogWithOfferings(catalogBody, offeringsInfo, 400, OFFERS_NOT_OBSOLETE_CATALOG, done);
    });

    it('should allow to make a catalog obsolete when there are two attached obsolete offerings', function(done) {
        var catalogBody = JSON.stringify({
            lifecycleStatus: 'obsolete'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    id: 7,
                    lifecycleStatus: 'ObSoLEte'
                },
                {
                    id: 8,
                    lifecycleStatus: 'obsolete'
                }
            ]
        };

        testUpdateCatalogWithOfferings(catalogBody, offeringsInfo, null, null, done);
    });

    it('should not allow to make a catalog obsolete when there is at least one attached offering with retired status', function(done) {
        var catalogBody = JSON.stringify({
            lifecycleStatus: 'ObsOletE'
        });

        var offeringsInfo = {
            requestStatus: 200,
            offerings: [
                {
                    id: 7,
                    lifecycleStatus: 'retired'
                },
                {
                    id: 8,
                    lifecycleStatus: 'obsolete'
                }
            ]
        };

        testUpdateCatalogWithOfferings(catalogBody, offeringsInfo, 400, OFFERS_NOT_OBSOLETE_CATALOG, done);
    });

    it('should not allow to make a catalog obsolete if the attached offerings cannot be retrieved', function(done) {
        var catalogBody = JSON.stringify({
            lifecycleStatus: 'obsolete'
        });

        var offeringsInfo = {
            requestStatus: 404, //useless
            offerings: []
        };

        testUpdateCatalog(catalogBody, offeringsInfo, 200, null, done);
    });

    // CATEGORIES

    var testUpdateCategory = function(
        method,
        admin,
        oldStateRequest,
        existingCategoriesRequest,
        parentCategoryRequest,
        updatedCategory,
        errorStatus,
        errorMessage,
        done
    ) {
        var checkRoleMethod = jasmine.createSpy();
        checkRoleMethod.and.returnValue(admin);

        var utils = {
            hasRole: checkRoleMethod
        };

        var catalogApi = getCatalogApi({}, {}, utils);

        const userName = 'test';
        const apiBase = '/api';
        const basicPath = '/category';
        const categoryResourcePath = basicPath + '/7';
        const protocol = config.endpoints.catalog.appSsl ? 'https' : 'http';
        const url = protocol + '://' + config.endpoints.catalog.host + ':' + config.endpoints.catalog.port;

        // The mock server that will handle the request to retrieve the old state of the category
        if (oldStateRequest.body) {
            oldStateRequest.body.validFor = {};
        }
        nock(url)
            .get(apiBase + categoryResourcePath)
            .reply(oldStateRequest.status, JSON.stringify(oldStateRequest.body));

        if (existingCategoriesRequest) {
            // The mock server that will handle the request to retrieve categories with the same properties
            nock(url)
                .get(apiBase + basicPath + existingCategoriesRequest.query)
                .reply(existingCategoriesRequest.status, JSON.stringify(existingCategoriesRequest.body));
        }

        if (parentCategoryRequest) {
            // The mock server that will handle the request to retrieve parent categories
            var parentId = updatedCategory.parentId ? updatedCategory.parentId : oldStateRequest.body.parentId;
            nock(url)
                .get(apiBase + basicPath + '/' + parentId)
                .reply(parentCategoryRequest.status);
        }

        // Call the method
        var req = {
            method: method,
            apiUrl: basepath + categoryResourcePath,
            user: {
                id: userName,
                roles: []
            },
            body: JSON.stringify(updatedCategory)
        };

        catalogApi.checkPermissions(req, function(err) {
            if (errorStatus && errorMessage) {
                expect(err.status).toBe(errorStatus);
                expect(err.message).toBe(errorMessage);
            } else {
                expect(err).toBe(null);
            }

            done();
        });
    };

    it('should allow to delete category when admin', function(done) {
        testUpdateCategory('DELETE', true, { status: 200, body: {} }, null, null, null, null, null, done);
    });

    it('should not allow to delete category when no admin', function(done) {
        testUpdateCategory(
            'DELETE',
            false,
            { status: 200, body: {} },
            null,
            null,
            null,
            403,
            ONLY_ADMINS_MODIFY_CATEGORIES,
            done
        );
    });

    it('should not allow to delete category when category cannot be retrieved', function(done) {
        testUpdateCategory('DELETE', false, { status: 500, body: {} }, null, null, null, 500, FAILED_TO_RETRIEVE, done);
    });

    it('should allow to update description of a category when admin', function(done) {
        testUpdateCategory(
            'PATCH',
            true,
            { status: 200, body: { name: 'invalid', isRoot: true } },
            null,
            null,
            { description: 'another-description' },
            null,
            null,
            done
        );
    });

    it('should allow to update name of a root category when admin', function(done) {
        var categoryName = 'valid';

        var categoriesRequest = {
            query: '?lifecycleStatus=Launched&name=' + categoryName + '&isRoot=true',
            status: 200,
            body: []
        };

        testUpdateCategory(
            'PATCH',
            true,
            { status: 200, body: { name: 'invalid', isRoot: true } },
            categoriesRequest,
            null,
            { name: categoryName },
            null,
            null,
            done
        );
    });

    it('should allow to update a category when fields include but they do not change', function(done) {
        var category = { name: 'valid', isRoot: false, parentId: 7 };
        var parentCategoryRequest = { status: 200 };

        testUpdateCategory(
            'PATCH',
            true,
            { status: 200, body: category },
            null,
            parentCategoryRequest,
            category,
            null,
            null,
            done
        );
    });

    it(
        'should not allow to update name of a root category when admin and there are another category with the ' +
        'same name',
        function(done) {
            var categoryName = 'valid';

            var categoriesRequest = {
                query: '?lifecycleStatus=Launched&name=' + categoryName + '&isRoot=true',
                status: 200,
                body: [{}]
            };

            testUpdateCategory(
                'PATCH',
                true,
                { status: 200, body: { name: 'invalid', isRoot: true } },
                categoriesRequest,
                null,
                { name: categoryName },
                409,
                CATEGORY_EXISTS,
                done
            );
        }
    );

    it('should not allow to update name of a root category when admin and existing categories cannot be retrieved', function(done) {
        var categoryName = 'valid';

        var categoriesRequest = {
            query: '?lifecycleStatus=Launched&name=' + categoryName + '&isRoot=true',
            status: 500,
            body: []
        };

        testUpdateCategory(
            'PATCH',
            true,
            { status: 200, body: { name: 'invalid', isRoot: true } },
            categoriesRequest,
            null,
            { name: categoryName },
            500,
            CATEGORIES_CANNOT_BE_CHECKED,
            done
        );
    });

    it('should allow to update name of a non-root category when admin', function(done) {
        var categoryName = 'correct';
        var parentId = 7;

        var categoriesRequest = {
            query: '?lifecycleStatus=Launched&name=' + categoryName + '&parentId=' + parentId,
            status: 200,
            body: []
        };
        var parentCategoryRequest = { status: 200 };

        testUpdateCategory(
            'PATCH',
            true,
            { status: 200, body: { name: 'invalid', isRoot: false, parentId: parentId } },
            categoriesRequest,
            parentCategoryRequest,
            { name: categoryName },
            null,
            null,
            done
        );
    });

    it(
        'should not allow to update name of a non-root category when admin and there are another category with ' +
        'the same name',
        function(done) {
            var categoryName = 'correct';
            var parentId = 7;

            var categoriesRequest = {
                query: '?lifecycleStatus=Launched&name=' + categoryName + '&parentId=' + parentId,
                status: 200,
                body: [{}]
            };
            var parentCategoryRequest = { status: 200 };

            testUpdateCategory(
                'PATCH',
                true,
                { status: 200, body: { name: 'invalid', isRoot: false, parentId: parentId } },
                categoriesRequest,
                parentCategoryRequest,
                { name: categoryName },
                409,
                CATEGORY_EXISTS,
                done
            );
        }
    );

    it(
        'should not allow to update name of a non-root category when admin and existing categories cannot ' +
        'be retrieved',
        function(done) {
            var categoryName = 'correct';
            var parentId = 7;

            var categoriesRequest = {
                query: '?lifecycleStatus=Launched&name=' + categoryName + '&parentId=' + parentId,
                status: 500,
                body: []
            };
            var parentCategoryRequest = { status: 200 };

            testUpdateCategory(
                'PATCH',
                true,
                { status: 200, body: { name: 'invalid', isRoot: false, parentId: parentId } },
                categoriesRequest,
                parentCategoryRequest,
                { name: categoryName },
                500,
                CATEGORIES_CANNOT_BE_CHECKED,
                done
            );
        }
    );

    it('should not allow to update category when no admin', function(done) {
        testUpdateCategory(
            'PATCH',
            false,
            { status: 200, body: { name: 'invalid', isRoot: true } },
            null,
            null,
            { name: 'correct' },
            403,
            ONLY_ADMINS_MODIFY_CATEGORIES,
            done
        );
    });

    it('should not allow to update category when category cannot be retrieved', function(done) {
        testUpdateCategory(
            'PATCH',
            true,
            { status: 500, body: null },
            null,
            null,
            { name: 'correct' },
            500,
            FAILED_TO_RETRIEVE,
            done
        );
    });

    it('should not allow to update category when trying to remove parent ID', function(done) {
        testUpdateCategory(
            'PATCH',
            true,
            { status: 200, body: { name: 'invalid', isRoot: false, parentId: 9 } },
            null,
            null,
            { name: 'correct', parentId: null },
            400,
            MISSING_PARENT_ID,
            done
        );
    });

    it('should not allow to update category when setting it as non-root without parent', function(done) {
        testUpdateCategory(
            'PATCH',
            true,
            { status: 200, body: { name: 'invalid' } },
            null,
            null,
            { name: 'correct', isRoot: false },
            400,
            MISSING_PARENT_ID,
            done
        );
    });

    it('should allow to update category when setting it as non-root and parent already set', function(done) {
        var categoryName = 'correct';
        var parentId = 7;

        var categoriesRequest = {
            query: '?lifecycleStatus=Launched&name=' + categoryName + '&parentId=' + parentId,
            status: 200,
            body: []
        };
        var parentCategoryRequest = { status: 200 };

        testUpdateCategory(
            'PATCH',
            true,
            { status: 200, body: { name: 'invalid', parentId: parentId } },
            categoriesRequest,
            parentCategoryRequest,
            { name: categoryName, isRoot: false },
            null,
            null,
            done
        );
    });

    it(
        'should not allow to update category when setting it as non-root and parent already set and another category ' +
        'with the same properties exists',
        function(done) {
            var categoryName = 'correct';
            var parentId = 7;

            var categoriesRequest = {
                query: '?lifecycleStatus=Launched&name=' + categoryName + '&parentId=' + parentId,
                status: 200,
                body: [{}]
            };
            var parentCategoryRequest = { status: 200 };

            testUpdateCategory(
                'PATCH',
                true,
                { status: 200, body: { name: 'invalid', parentId: parentId } },
                categoriesRequest,
                parentCategoryRequest,
                { name: categoryName, isRoot: false },
                409,
                CATEGORY_EXISTS,
                done
            );
        }
    );

    it(
        'should not allow to update category when setting it as non-root and parent already set and existing ' +
        'categories cannot be retrieved',
        function(done) {
            var categoryName = 'correct';
            var parentId = 7;

            var categoriesRequest = {
                query: '?lifecycleStatus=Launched&name=' + categoryName + '&parentId=' + parentId,
                status: 500,
                body: []
            };
            var parentCategoryRequest = { status: 200 };

            testUpdateCategory(
                'PATCH',
                true,
                { status: 200, body: { name: 'invalid', parentId: parentId } },
                categoriesRequest,
                parentCategoryRequest,
                { name: categoryName, isRoot: false },
                500,
                CATEGORIES_CANNOT_BE_CHECKED,
                done
            );
        }
    );

    it('should not allow to update category when setting it as root category and parent specified', function(done) {
        testUpdateCategory(
            'PATCH',
            true,
            { status: 200, body: { name: 'invalid' } },
            null,
            null,
            { name: 'correct', isRoot: true, parentId: 7 },
            400,
            PARENT_ID_INCLUDED,
            done
        );
    });

    it('should not allow to update category when setting it as root category and parent specified #2', function(done) {
        testUpdateCategory(
            'PATCH',
            true,
            { status: 200, body: { name: 'invalid', isRoot: false, parentId: 7 } },
            null,
            null,
            { name: 'correct', isRoot: true },
            400,
            PARENT_ID_INCLUDED,
            done
        );
    });

    it('should allow to update category when setting it as root category and parent removed', function(done) {
        var categoryName = 'correct';

        var categoriesRequest = {
            query: '?lifecycleStatus=Launched&name=' + categoryName + '&isRoot=true',
            status: 200,
            body: []
        };

        testUpdateCategory(
            'PATCH',
            true,
            { status: 200, body: { name: 'invalid', isRoot: false, parentId: 7 } },
            categoriesRequest,
            null,
            { name: categoryName, isRoot: true, parentId: null },
            null,
            null,
            done
        );
    });

    it(
        'should not allow to update category when setting it as root category and parent removed and another ' +
        'root category with the same name exists',
        function(done) {
            var categoryName = 'correct';

            var categoriesRequest = {
                query: '?lifecycleStatus=Launched&name=' + categoryName + '&isRoot=true',
                status: 200,
                body: [{}]
            };

            testUpdateCategory(
                'PATCH',
                true,
                { status: 200, body: { name: 'invalid', isRoot: false, parentId: 7 } },
                categoriesRequest,
                null,
                { name: categoryName, isRoot: true, parentId: null },
                409,
                CATEGORY_EXISTS,
                done
            );
        }
    );

    it(
        'should not allow to update category when setting it as root category and parent removed and existing ' +
        'categories cannot be retrieved',
        function(done) {
            var categoryName = 'correct';

            var categoriesRequest = {
                query: '?lifecycleStatus=Launched&name=' + categoryName + '&isRoot=true',
                status: 500,
                body: []
            };

            testUpdateCategory(
                'PATCH',
                true,
                { status: 200, body: { name: 'invalid', isRoot: false, parentId: 7 } },
                categoriesRequest,
                null,
                { name: categoryName, isRoot: true, parentId: null },
                500,
                CATEGORIES_CANNOT_BE_CHECKED,
                done
            );
        }
    );

    it('should not allow to update category when adding parent to a root category', function(done) {
        testUpdateCategory(
            'PATCH',
            true,
            { status: 200, body: { name: 'invalid', isRoot: true } },
            null,
            null,
            { name: 'correct', parentId: 7 },
            400,
            PARENT_ID_INCLUDED,
            done
        );
    });

    it('should allow to update category when adding parent to a root category and setting it as non-root', function(done) {
        var categoryName = 'correct';
        var parentId = 7;

        var categoriesRequest = {
            query: '?lifecycleStatus=Launched&name=' + categoryName + '&parentId=' + parentId,
            status: 200,
            body: []
        };
        var parentCategoryRequest = { status: 200 };

        testUpdateCategory(
            'PATCH',
            true,
            { status: 200, body: { name: 'invalid', isRoot: true } },
            categoriesRequest,
            parentCategoryRequest,
            { name: categoryName, parentId: parentId, isRoot: false },
            null,
            null,
            done
        );
    });

    it(
        'should not allow to update category when adding parent to a root category and setting it as non-root and ' +
        'there is already a category with the same properties',
        function(done) {
            var categoryName = 'correct';
            var parentId = 7;

            var categoriesRequest = {
                query: '?lifecycleStatus=Launched&name=' + categoryName + '&parentId=' + parentId,
                status: 200,
                body: [{}]
            };
            var parentCategoryRequest = { status: 200 };

            testUpdateCategory(
                'PATCH',
                true,
                { status: 200, body: { name: 'invalid', isRoot: true } },
                categoriesRequest,
                parentCategoryRequest,
                { name: categoryName, parentId: parentId, isRoot: false },
                409,
                CATEGORY_EXISTS,
                done
            );
        }
    );

    it(
        'should not allow to update category when adding parent to a root category and setting it as non-root and ' +
        'existing categories cannot be retrieved',
        function(done) {
            var categoryName = 'correct';
            var parentId = 7;

            var categoriesRequest = {
                query: '?lifecycleStatus=Launched&name=' + categoryName + '&parentId=' + parentId,
                status: 500,
                body: []
            };
            var parentCategoryRequest = { status: 200 };

            testUpdateCategory(
                'PATCH',
                true,
                { status: 200, body: { name: 'invalid', isRoot: true } },
                categoriesRequest,
                parentCategoryRequest,
                { name: categoryName, parentId: parentId, isRoot: false },
                500,
                CATEGORIES_CANNOT_BE_CHECKED,
                done
            );
        }
    );

    it('should not allow to update non-root category when parent is not a valid category', function(done) {
        var categoryName = 'correct';
        var parentId = 7;

        var categoriesRequest = {
            query: '?lifecycleStatus=Launched&name=' + categoryName + '&parentId=' + parentId,
            status: 200,
            body: [{}]
        };
        var parentCategoryRequest = { status: 404 };

        testUpdateCategory(
            'PATCH',
            true,
            { status: 200, body: { name: 'invalid', isRoot: true } },
            categoriesRequest,
            parentCategoryRequest,
            { name: categoryName, parentId: parentId, isRoot: false },
            400,
            INVALID_CATEGORY_ID + parentId,
            done
        );
    });

    it('should not allow to update non-root category when parent category cannot be retrieved', function(done) {
        var categoryName = 'correct';
        var parentId = 7;

        var categoriesRequest = {
            query: '?lifecycleStatus=Launched&name=' + categoryName + '&parentId=' + parentId,
            status: 200,
            body: [{}]
        };
        var parentCategoryRequest = { status: 500 };

        var errorMsg = CATEGORY_CANNOT_BE_CHECKED[0] + parentId + CATEGORY_CANNOT_BE_CHECKED[1];

        testUpdateCategory(
            'PATCH',
            true,
            { status: 200, body: { name: 'invalid', isRoot: true } },
            categoriesRequest,
            parentCategoryRequest,
            { name: categoryName, parentId: parentId, isRoot: false },
            500,
            errorMsg,
            done
        );
    });

    describe('Test index in checkPermissions middleware', function() {
        var helperUrls = {
            catalog: { url: '/catalog', f: 'searchCatalogs' },
            product: { url: '/productSpecification', f: 'searchProducts' },
            offer: { url: '/productOffering', f: 'searchOfferings' }
        };

        var errorRequestHelper = function errorRequestHelper(done, base, url, query) {
            var pathname = helperUrls[base].url;
            url = pathname + '?' + url;

            var indexes = {};
            indexes[helperUrls[base].f] = () => Promise.reject('Error');

            var catalogApi = getCatalogApi({}, {}, {}, {}, indexes);
            var req = {
                method: 'GET',
                apiUrl: url,
                _parsedUrl: {
                    pathname: pathname
                },
                query: query
            };

            catalogApi.checkPermissions(req, function() {
                expect(req.apiUrl).toEqual(url);
                done();
            });
        };

        var requestHelper = function requestHelper(done, base, results, url, query, expectedUrl, expectedQuery) {
            var pathname = helperUrls[base].url;
            url = pathname + '?' + url;
            expectedUrl = pathname + '?' + expectedUrl;

            var indexes = {};
            indexes[helperUrls[base].f] = (q) => {
                if (expectedQuery) {
                    expect(q).toEqual(expectedQuery);
                }

                return Promise.resolve(results.map((x) => ({ document: { originalId: x } })));
            };
            
            var catalogApi = getCatalogApi({}, {}, {}, {}, indexes);
            var req = {
                method: 'GET',
                apiUrl: url,
                _parsedUrl: {
                    pathname: pathname
                },
                query: query
            };

            catalogApi.checkPermissions(req, function() {
                expect(req.apiUrl).toEqual(expectedUrl);
                done();
            });
        };

        it('should not change request URL when catalog index fails', function(done) {
            errorRequestHelper(done, 'catalog', 'relatedParty.id=rock', { 'relatedParty.id': 'rock' });
        });

        // it('should change request URL to not add any id if no catalog results', function(done) {
        // 	requestHelper(
        // 		done,
        // 		'catalog',
        // 		[],
        // 		'relatedParty.id=someother',
        // 		{
        // 			'relatedParty.id': 'someother'
        // 		},
        // 		'id=',
        // 		{
        // 			sort: {
        // 				field: 'lastUpdate',
        // 				direction: 'desc'
        // 			},
        // 			query: {
        // 				AND: { relatedPartyHash: [md5('someother')] }
        // 			}
        // 		}
        // 	);
        // });

        // it('should change request URL to include catalog IDs when relatedParty.id is provided', function(done) {
        // 	requestHelper(
        // 		done,
        // 		'catalog',
        // 		[2, 12],
        // 		'relatedParty.id=rock-8&extraparam=hola&depth=2&fields=name',
        // 		{
        // 			'relatedParty.id': 'rock-8',
        // 			extraparam: 'hola',
        // 			depth: '2',
        // 			fields: 'name'
        // 		},
        // 		'id=2,12&depth=2&fields=name',
        // 		{
        // 			sort: {
        // 				field: 'lastUpdate',
        // 				direction: 'desc'
        // 			},
        // 			query: {
        // 				AND: { relatedPartyHash: [md5('rock-8')] }
        // 			}
        // 		}
        // 	);
        // });

        it('should not change request URL when product index fails', function(done) {
            errorRequestHelper(done, 'product', 'relatedParty.id=rock', { 'relatedParty.id': 'rock' });
        });

        // it('should change request URL to not add any id if no product results', function(done) {
        // 	requestHelper(
        // 		done,
        // 		'product',
        // 		[],
        // 		'relatedParty.id=someother',
        // 		{
        // 			'relatedParty.id': 'someother'
        // 		},
        // 		'id=',
        // 		{
        // 			sort: {
        // 				field: 'lastUpdate',
        // 				direction: 'desc'
        // 			},
        // 			query: {
        // 				AND: { relatedPartyHash: [md5('someother')] }
        // 			}
        // 		}
        // 	);
        // });

        // it('should change request URL to include product IDs when relatedParty.id is provided', function(done) {
        // 	requestHelper(
        // 		done,
        // 		'product',
        // 		[3, 4, 13],
        // 		'relatedParty.id=rock&size=3',
        // 		{
        // 			'relatedParty.id': 'rock',
        // 			size: 3
        // 		},
        // 		'id=3,4,13',
        // 		{
        // 			sort: {
        // 				field: 'lastUpdate',
        // 				direction: 'desc'
        // 			},
        // 			query: {
        // 				AND: { relatedPartyHash: [md5('rock')] }
        // 			}
        // 		}
        // 	);
        // });

        it('should not change request URL when offer index fails', function(done) {
            errorRequestHelper(done, 'offer', 'relatedParty=rock', { relatedParty: 'rock' });
        });

        // it('should request for category', function(done) {
        // 	requestHelper(
        // 		done,
        // 		'offer',
        // 		[],
        // 		'category.id=201',
        // 		{
        // 			'category.id': 201
        // 		},
        // 		'id=',
        // 		{
        // 			sort: {
        // 				field: 'lastUpdate',
        // 				direction: 'desc'
        // 			},
        // 			query: {
        // 				AND: { categoriesId: ['000000000201'] }
        // 			}
        // 		}
        // 	);
        // });

        // it('should request for category name', function(done) {
        // 	requestHelper(
        // 		done,
        // 		'offer',
        // 		[],
        // 		'category.name=TesTCat',
        // 		{
        // 			'category.name': 'TesTCat'
        // 		},
        // 		'id=',
        // 		{
        // 			sort: {
        // 				field: 'lastUpdate',
        // 				direction: 'desc'
        // 			},
        // 			query: {
        // 				AND: { categoriesName: [md5('testcat')] }
        // 			}
        // 		}
        // 	);
        // });

        // it('should change request URL to not add any id if no offer results', function(done) {
        // 	requestHelper(
        // 		done,
        // 		'offer',
        // 		[],
        // 		'relatedParty=someother',
        // 		{
        // 			relatedParty: 'someother'
        // 		},
        // 		'id=',
        // 		{
        // 			sort: {
        // 				field: 'lastUpdate',
        // 				direction: 'desc'
        // 			},
        // 			query: {
        // 				AND: { userId: [md5('someother')] }
        // 			}
        // 		}
        // 	);
        // });

        // it('should change request URL to include offering IDs when the related party is provided', function(done) {
        // 	requestHelper(
        // 		done,
        // 		'offer',
        // 		[9, 11],
        // 		'relatedParty=rock&offset=3&other=test&size=25',
        // 		{
        // 			relatedParty: 'rock',
        // 			offset: 3,
        // 			size: 25,
        // 			other: 'test'
        // 		},
        // 		'id=9,11',
        // 		{
        // 			offset: 3,
        // 			pageSize: 25,
        // 			sort: {
        // 				field: 'lastUpdate',
        // 				direction: 'desc'
        // 			},
        // 			query: {
        // 				AND: { userId: [md5('rock')] }
        // 			}
        // 		}
        // 	);
        // });

        var testQueryAllIndex = function testQueryAllIndex(done, base) {
            requestHelper(done, base, [1, 2], '', {}, 'id=1,2', {
                sort: {
                    field: 'lastUpdate',
                    direction: 'desc'
                },
                query: { AND: { '*': ['*'] } }
            });
        };

        var testQueryParameters = function testQueryParameters(done, base, params) {
            // Transform object to param=value&param2=value2
            var paramUrl = Object.keys(params)
                .map((key) => key + '=' + params[key])
                .join('&');
            // Transform object to index AND query (String keys must be lower case to perform index search correctly)
            var ANDs = {};
            Object.keys(params).forEach((key) => {
                if (key != 'isBundle') {
                    ANDs[key] = [typeof params[key] === 'string' ? params[key].toLowerCase() : params[key]]
                } else {
                    ANDs[key] = params[key] == 'true' ? ['t'] : ['f'];
                }
            });

            requestHelper(done, base, [7, 9, 11], paramUrl, params, 'id=7,9,11', {
                sort: {
                    field: 'lastUpdate',
                    direction: 'desc'
                },
                query: { AND: ANDs }
            });
        };

        // CATALOGS

    // 	it('should change request URL to include catalog IDs when no parameter is provided', function(done) {
    // 		testQueryAllIndex(done, 'catalog');
    // 	});

    // 	it('should change request URL to include catalog IDs when simple lifecycleStatus is provided', function(done) {
    // 		testQueryParameters(done, 'catalog', { lifecycleStatus: 'Active' });
    // 	});

    // 	it('should change request URL to include catalog IDs when multiple lifecycleStatus are provided', function(done) {
    // 		requestHelper(
    // 			done,
    // 			'catalog',
    // 			[7, 9, 11],
    // 			'lifecycleStatus=Active,Disabled',
    // 			{ lifecycleStatus: 'Active,Disabled' },
    // 			'id=7,9,11',
    // 			{
    // 				sort: {
    // 					field: 'lastUpdate',
    // 					direction: 'desc'
    // 				},
    // 				query: [
    // 					{
    // 						AND: { lifecycleStatus: ['active'] }
    // 					},
    // 					{
    // 						AND: { lifecycleStatus: ['disabled'] }
    // 					}
    // 				]
    // 			}
    // 		);
    // 	});

    // 	it('should change request URL to include catalog IDs when name is provided', function(done) {
    // 		testQueryParameters(done, 'catalog', { name: 'CatalogName' });
    // 	});

    // 	it('should change request URL to include catalog IDs when lifecycleStatus and name are provided', function(done) {
    // 		testQueryParameters(done, 'catalog', { lifecycleStatus: 'Obsolete', name: 'CatalogName' });
    // 	});

    // 	// PRODUCTS

    // 	it('should change request URL to include product IDs when no parameter are provided', function(done) {
    // 		testQueryAllIndex(done, 'product');
    // 	});

    // 	it('should change request URL to include product IDs when lifecycleStatus is provided', function(done) {
    // 		testQueryParameters(done, 'product', { lifecycleStatus: 'Enable' });
    // 	});

    // 	it('should change request URL to include product IDs when isBundle is provided', function(done) {
    // 		testQueryParameters(done, 'product', { isBundle: true });
    // 	});

    // 	it('should change request URL to include product IDs when productNumber is provided', function(done) {
    // 		testQueryParameters(done, 'product', { productNumber: 234 });
    // 	});

    // 	it('should change request URL to include product IDs when lifecycleStatus, isBundle and productNumber are provided', function(done) {
    // 		testQueryParameters(done, 'product', { lifecycleStatus: 'Enable', isBundle: false, productNumber: 256 });
    // 	});

    // 	// OFFERINGS

    // 	it('should change request URL to include offer IDs when no parameter are provided', function(done) {
    // 		testQueryAllIndex(done, 'offer');
    // 	});

    // 	it('should change request URL to include offer IDs when lifecycleStatus is provided', function(done) {
    // 		testQueryParameters(done, 'offer', { lifecycleStatus: 'Active' });
    // 	});

    // 	it('should change request URL to include offer IDs when isBundle is provided', function(done) {
    // 		testQueryParameters(done, 'offer', { isBundle: true });
    // 	});

    // 	it('should change request URL to include offer IDs when lifecycleStatus and isBundle are provided', function(done) {
    // 		testQueryParameters(done, 'offer', { lifecycleStatus: 'Obsolete', isBundle: false });
    // 	});
    });

    describe('Charging ordinary update validation', function() {
        const configuredUtils = proxyquire('../../../lib/utils', { './../config.js': config });
        const client = proxyquire('../../../lib/store', {
            './../config': config, './utils': configuredUtils
        }).storeClient;
        const catalogEndpoint = config.endpoints.catalog;
        const catalogUrl = configuredUtils.getAPIURL(catalogEndpoint.appSsl, catalogEndpoint.host, catalogEndpoint.port, '');
        const charging = config.endpoints.charging;
        const backendUrl = configuredUtils.getAPIURL(charging.appSsl, charging.host, charging.port, '');
        const provider = {
            id: 'provider', partyId: 'provider-party', accessToken: 'provider-token',
            email: 'provider@example.org', displayName: 'Provider', roles: [{ name: config.roles.seller }]
        };

        function check(type, backendStatus, characteristics, owned, done) {
            const product = {
                id: 'product-1', name: 'Product', lifecycleStatus: 'Active', version: '1.0', validFor: {},
                relatedParty: [{ id: provider.partyId, role: config.roles.seller }],
                productSpecCharacteristic: [
                    { name: 'Color', productSpecCharacteristicValue: [{ value: 'blue' }] },
                    { name: 'asset type', productSpecCharacteristicValue: [{ value: 'ordinary value' }] },
                    { name: 'media type', productSpecCharacteristicValue: [{ value: 'JSON' }] },
                    { name: 'location', productSpecCharacteristicValue: [{ value: 'http://example.org' }] }
                ]
            };
            const previous = type === 'product' ? product : {
                id: 'offer-1', name: 'Offering', lifecycleStatus: 'Active', validFor: {},
                productSpecification: { id: product.id }, relatedParty: product.relatedParty,
                prodSpecCharValueUse: [{ name: 'Color' }]
            };
            const collection = type === 'product' ? 'productSpecification' : 'productOffering';
            const characteristicField = type === 'product' ? 'productSpecCharacteristic' : 'prodSpecCharValueUse';
            const patch = { description: 'Updated' };
            if (type === 'offering') patch['@schemaLocation'] = config.offeringSchema;
            if (characteristics !== undefined) patch[characteristicField] = characteristics;
            const proposed = Object.assign({}, previous, patch);
            const path = '/' + collection + '/' + previous.id;
            nock(catalogUrl).get('/api' + path).reply(200, previous);
            if (type === 'offering') nock(catalogUrl).get('/api/productSpecification/' + product.id).reply(200, product);
            const job = charging.apiPath + '/charging/api/assetManagement/assets/' + (type === 'product' ? 'validateJob' : 'offeringJob');
            const order = [];
            let pre = nock(backendUrl, { reqheaders: {
                authorization: 'Bearer provider-token', 'content-type': 'application/json', 'x-party-id': provider.partyId
            } }).post(job, { action: 'update', [type]: proposed });
            pre = backendStatus === 'network' ? pre.replyWithError('Connection reset') : pre.reply(backendStatus, () => {
                order.push('update'); return { error: 'Update rejected' };
            });
            const saved = Object.assign({}, proposed, { href: '/saved/' + previous.id });
            const write = nock(catalogUrl).patch('/api' + path, patch).reply(200, () => {
                order.push('write'); return saved;
            }, { 'content-type': 'application/json' });
            const post = nock(backendUrl).post(job, { action: 'post-update', [type]: saved }).reply(200, () => {
                order.push('post-update'); return {};
            });
            const api = getCatalogApi({ storeClient: client }, {
                isOwner: () => owned, validateCharacteristics: () => true,
                validateDescriptionField: () => null
            }, configuredUtils, {}, {
                updateDocument: () => Promise.resolve()
            });
            const tmf = proxyquire('../../../controllers/tmf', {
                './../config': config, './../lib/utils': configuredUtils, './../lib/logger': testUtils.emptyLogger,
                './tmf-apis/catalog': { catalog: api }
            }).tmf();
            const req = {
                method: 'PATCH', user: provider, apiUrl: '/catalog' + path, url: '/catalog' + path,
                body: JSON.stringify(patch), headers: {}, connection: { remoteAddress: '127.0.0.1' }, get: () => undefined
            };
            const res = jasmine.createSpyObj('res', ['status', 'json', 'setHeader', 'end']);
            res.status.and.returnValue(res);
            res.json.and.callFake((body) => {
                if (!owned) {
                    expect(res.status).toHaveBeenCalledWith(403);
                    expect(pre.isDone()).toBe(false);
                } else if (backendStatus !== 200) {
                    expect(res.status).toHaveBeenCalledWith(backendStatus === 'network' ? 504 : backendStatus === 202 ? 502 : backendStatus);
                    expect(pre.isDone()).toBe(true);
                } else {
                    expect(res.status).toHaveBeenCalledWith(200);
                    expect(body).toEqual(saved);
                    expect(order).toEqual(['update', 'write', 'post-update']);
                }
                expect(write.isDone()).toBe(owned && backendStatus === 200);
                expect(post.isDone()).toBe(owned && backendStatus === 200);
                done();
            });
            tmf.checkPermissions(req, res);
        }

        ['product', 'offering'].forEach((type) => {
            [undefined, [], [{ name: 'New characteristic' }]].forEach((characteristics) => {
                it('validates complete proposed ' + type + ' including characteristics ' + JSON.stringify(characteristics), (done) =>
                    check(type, 200, characteristics, true, done));
            });
            [400, 403, 409, 422, 500, 202, 'network'].forEach((status) => {
                it('blocks ' + type + ' write and post-update on validation result ' + status, (done) =>
                    check(type, status, undefined, true, done));
            });
            it('preserves ownership checks before ' + type + ' backend validation', (done) =>
                check(type, 200, undefined, false, done));
        });
    });

    describe('Post validation', function() {
        var body = {
            id: '1'
        };

        var user = {
            username: 'test',
            partyId: 'test'
        };

        var off = {
            id: '1',
            catalog: '1'
        };

        var versionUpdate = {
            version: '1.1',
            productSpecCharacteristic: []
        };

        var testPostValidation = function(req, validator, done) {
            var callCallback = (a, b, cb) => {
                cb(null);
            };

            var storeMethods = ['attachProduct', 'attachOffering', 'postUpdateOffering', 'attachUpgradedProduct', 'postCreateProduct', 'postUpdateProduct', 'postCreateOffering'];
            var storeClientMock = jasmine.createSpyObj('storeClient', storeMethods);

            storeMethods.forEach((method) => {
                storeClientMock[method].and.callFake(callCallback);
            });

            var storeClient = {
                storeClient: storeClientMock
            };

            var catalogApi = getCatalogApi(storeClient, {}, {}, {}, {
                indexDocument: () => {
                    return Promise.resolve();
                },
                updateDocument: () => {
                    return Promise.resolve();
                }
            });

            if (req.status == null) req.status = 200;
            catalogApi.executePostValidation(req, function(err) {
                expect(err).toBe(null);
                validator(storeClientMock);
                done();
            });
        };

        describe('Charging post-action signals', function() {
            const backendConfig = config.endpoints.charging;
            const backend = (backendConfig.appSsl ? 'https' : 'http') + '://' + backendConfig.host + ':' + backendConfig.port;
            const backendUtils = proxyquire('../../../lib/utils', { './../config.js': config });
            const backendClient = proxyquire('../../../lib/store', {
                './../config': config, './utils': backendUtils
            }).storeClient;
            const provider = {
                id: 'provider', partyId: 'provider-party', userId: 'operator',
                accessToken: 'provider-token', email: 'provider@example.org', displayName: 'Provider',
                roles: [{ name: config.roles.seller }]
            };

            ['product', 'offering'].forEach((type) => {
                ['POST', 'PATCH'].forEach((method) => {
                    [200, 422, 502, 'network'].forEach((backendStatus) => {
                        it('sends ' + type + ' ' + method + ' post-action and preserves success on backend result ' + backendStatus, function(done) {
                            const log = jasmine.createSpyObj('postLogger', ['info', 'warn', 'debug', 'error']);
                            spyOn(testUtils.emptyLogger.logger, 'getLogger').and.returnValue(log);
                            const indexDocument = jasmine.createSpy('indexDocument').and.returnValue(Promise.resolve());
                            const updateDocument = jasmine.createSpy('updateDocument').and.returnValue(Promise.resolve());
                            const catalogApi = getCatalogApi({ storeClient: backendClient }, {}, {}, {}, { indexDocument, updateDocument });
                            const saved = {
                                id: 'saved-1', href: '/saved/saved-1', name: 'Saved representation', version: '2.0',
                                lifecycleStatus: 'Active', relatedParty: [{ id: provider.partyId, role: config.roles.seller }]
                            };
                            if (type === 'product') saved.productSpecCharacteristic = [{ name: 'Plugin type', valueType: 'string' }];
                            else saved.productSpecification = { id: 'product-1' };
                            const action = method === 'POST' ? 'post-create' : 'post-update';
                            const collection = type === 'product' ? 'productSpecification' : 'productOffering';
                            const req = {
                                status: method === 'POST' ? 201 : 200, method: method,
                                apiUrl: '/catalog/' + collection + (method === 'POST' ? '' : '/saved-1'),
                                url: '/catalog/' + collection, user: provider, body: saved,
                                reqBody: JSON.stringify({ name: 'Partial original request' })
                            };
                            const path = backendConfig.apiPath + '/charging/api/assetManagement/assets/' +
                                (type === 'product' ? 'validateJob' : 'offeringJob');
                            let scope = nock(backend, { reqheaders: {
                                authorization: 'Bearer provider-token', 'x-party-id': provider.partyId,
                                'x-actor-id': provider.id, 'content-type': 'application/json'
                            } }).post(path, { action: action, [type]: saved });
                            scope = backendStatus === 'network' ? scope.replyWithError('Connection reset')
                                : scope.reply(backendStatus, { error: 'Plugin rejected post-action' });
                            catalogApi.executePostValidation(req, function(err) {
                                expect(err).toBe(null);
                                expect(scope.isDone()).toBe(true);
                                expect(req.body).toBe(saved);
                                expect(req.status).toBe(method === 'POST' ? 201 : 200);
                                if (backendStatus === 200) expect(log.warn).not.toHaveBeenCalled();
                                else {
                                    expect(log.warn.calls.count()).toBe(1);
                                    expect(log.warn.calls.argsFor(0)[0]).toContain(saved.id);
                                    expect(log.warn.calls.argsFor(0)[0]).toContain(action + ' failed');
                                }
                                if (type === 'offering') {
                                    expect(method === 'POST' ? indexDocument : updateDocument).toHaveBeenCalled();
                                }
                                done();
                            });
                        });
                    });

                    it('never sends ' + type + ' ' + method + ' post-actions after a failed TMForum write', function(done) {
                        const client = jasmine.createSpyObj('storeClient', ['postCreateProduct', 'postUpdateProduct', 'postCreateOffering', 'postUpdateOffering']);
                        const catalogApi = getCatalogApi({ storeClient: client }, {}, {}, {}, {});
                        const collection = type === 'product' ? 'productSpecification' : 'productOffering';
                        catalogApi.executePostValidation({
                            method: method, status: 409, apiUrl: '/catalog/' + collection + (method === 'POST' ? '' : '/saved-1')
                        }, function(err) {
                            expect(err).toBe(null);
                            Object.keys(client).forEach((key) => expect(client[key]).not.toHaveBeenCalled());
                            done();
                        });
                    });
                });
            });
        });

        const protocol = config.endpoints.catalog.appSsl ? 'https' : 'http';
        const serverUrl = protocol + '://' + config.endpoints.catalog.host + ':' + config.endpoints.catalog.port;
        const defaultCatalogPath = '/api/catalog/' + config.defaultId;

        ['id', 'href'].forEach((filterKey) => {
            it('should preserve offering search order using ' + filterKey, (done) => {
                const req = {
                    method: 'GET',
                    apiUrl: '/productOffering?' + filterKey + '=id1,id2,id3&limit=3&sttrs=id',
                    body: [{
                        id: 'id3'
                    }, {
                        id: 'id1'
                    }, {
                        id: 'id2'
                    }]
                }

                testPostValidation(
                    req,
                    () => {
                        expect(req.body).toEqual([{
                            id: 'id1'
                        }, {
                            id: 'id2'
                        }, {
                            id: 'id3'
                        }])
                    },
                    done
                );
            });

            it('should preserve catalog search order using ' + filterKey, (done) => {
                const req = {
                    method: 'GET',
                    apiUrl: '/catalog/catalog?' + filterKey + '=catalog-1,catalog-2,catalog-3&limit=3&sttrs=id',
                    body: [{
                        id: 'catalog-3'
                    }, {
                        id: 'catalog-1'
                    }, {
                        id: 'catalog-2'
                    }]
                }

                testPostValidation(
                    req,
                    () => {
                        expect(req.body).toEqual([{
                            id: 'catalog-1'
                        }, {
                            id: 'catalog-2'
                        }, {
                            id: 'catalog-3'
                        }])
                    },
                    done
                );
            });

            it('should omit missing catalog matches when ordering using ' + filterKey, (done) => {
                const req = {
                    method: 'GET',
                    apiUrl: '/catalog/catalog?' + filterKey + '=catalog-1,catalog-2,catalog-3&limit=3&sttrs=id',
                    body: [{
                        id: 'catalog-3'
                    }, {
                        id: 'catalog-1'
                    }]
                }

                testPostValidation(
                    req,
                    () => {
                        expect(req.body).toEqual([{
                            id: 'catalog-1'
                        }, {
                            id: 'catalog-3'
                        }])
                    },
                    done
                );
            });

        });

        it('should filter out ad-hoc offers when the user is not logged in', (done) => {
            const req = {
                method: 'GET',
                apiUrl: '/productOffering',
                body: [{
                    id: 'id3',
                    relatedParty: [{
                        id: '1234',
                        role: config.roles.customer
                    }]
                }, {
                    id: 'id1'
                }, {
                    id: 'id2'
                }]
            }

            testPostValidation(
                req,
                () => {
                    expect(req.body).toEqual([{
                        id: 'id1'
                    }, {
                        id: 'id2'
                    }])
                },
                done
            );
        });

        it('should filter out ad-hoc offers when the user is not the same', (done) => {
            const req = {
                method: 'GET',
                user: {
                    partyId: '5670'
                },
                apiUrl: '/productOffering',
                body: [{
                    id: 'id3',
                    relatedParty: [{
                        id: '1234',
                        role: config.roles.customer
                    }]
                }, {
                    id: 'id1'
                }, {
                    id: 'id2'
                }]
            }

            testPostValidation(
                req,
                () => {
                    expect(req.body).toEqual([{
                        id: 'id1'
                    }, {
                        id: 'id2'
                    }])
                },
                done
            );
        });

        it('should not filter out ad-hoc offers when the user is the same', (done) => {
            const req = {
                method: 'GET',
                user: {
                    partyId: '1234'
                },
                apiUrl: '/productOffering',
                body: [{
                    id: 'id3',
                    relatedParty: [{
                        id: '1234',
                        role: config.roles.customer
                    }]
                }, {
                    id: 'id1'
                }, {
                    id: 'id2'
                }]
            }

            testPostValidation(
                req,
                () => {
                    expect(req.body).toEqual([{
                        id: 'id3',
                        relatedParty: [{
                            id: '1234',
                            role: config.roles.customer
                        }]
                    }, {
                        id: 'id1'
                    }, {
                        id: 'id2'
                    }])
                },
                done
            );
        });

        it('should not filter out ad-hoc offers when the user is the seller', (done) => {
            const req = {
                method: 'GET',
                user: {
                    partyId: 'seller-id'
                },
                apiUrl: '/productOffering',
                body: [{
                    id: 'id3',
                    relatedParty: [{
                        id: '1234',
                        role: config.roles.customer
                    }, {
                        id: 'seller-id',
                        role: config.roles.seller
                    }]
                }, {
                    id: 'id1'
                }, {
                    id: 'id2'
                }]
            }

            testPostValidation(
                req,
                () => {
                    expect(req.body).toEqual([{
                        id: 'id3',
                        relatedParty: [{
                            id: '1234',
                            role: config.roles.customer
                        }, {
                            id: 'seller-id',
                            role: config.roles.seller
                        }]
                    }, {
                        id: 'id1'
                    }, {
                        id: 'id2'
                    }])
                },
                done
            );
        });

        it('should preserve the product creation response without a store attachment', function(done) {
            var req = {
                method: 'POST',
                apiUrl: '/productSpecification',
                body: body,
                user: user
            };

            testPostValidation(
                req,
                (storeMock) => {
                    expect(storeMock.postCreateProduct).toHaveBeenCalledWith(body, user, jasmine.any(Function));
                    expect(storeMock.attachProduct).not.toHaveBeenCalled();
                    expect(req.body).toBe(body);
                    expect(storeMock.attachOffering).not.toHaveBeenCalled();
                    expect(storeMock.postUpdateOffering).not.toHaveBeenCalled();
                    expect(storeMock.attachUpgradedProduct).not.toHaveBeenCalled();
                },
                done
            );
        });

        it('should not call the store attachment when the request is not a product creation', function(done) {
            var req = {
                method: 'GET',
                url: '/productSpecification',
                apiUrl: '/productSpecification',
                body: body,
                user: user
            };
            testPostValidation(
                req,
                (storeMock) => {
                    expect(storeMock.attachProduct).not.toHaveBeenCalled();
                    expect(storeMock.attachOffering).not.toHaveBeenCalled();
                    expect(storeMock.postUpdateOffering).not.toHaveBeenCalled();
                    expect(storeMock.attachUpgradedProduct).not.toHaveBeenCalled();
                },
                done
            );
        });

        it('should preserve the offering creation response without a store attachment', function(done) {
            var req = {
                method: 'POST',
                url: '/productOffering',
                apiUrl: '/catalog/productOffering',
                body: body,
                user: user
            };
            testPostValidation(
                req,
                (storeMock) => {
                    expect(storeMock.attachProduct).not.toHaveBeenCalled();
                    expect(storeMock.postCreateOffering).toHaveBeenCalledWith(body, user, jasmine.any(Function));
                    expect(storeMock.attachOffering).not.toHaveBeenCalled();
                    expect(req.body).toBe(body);
                    expect(storeMock.postUpdateOffering).not.toHaveBeenCalled();
                    expect(storeMock.attachUpgradedProduct).not.toHaveBeenCalled();
                },
                done
            );
        });

        [false, true].forEach((indexingFails) => {
            it('should complete offering creation without attachment when indexing ' + (indexingFails ? 'fails' : 'succeeds'), function(done) {
                const attachOffering = jasmine.createSpy('attachOffering');
                const postCreateOffering = jasmine.createSpy('postCreateOffering').and.callFake((body, user, cb) => cb(null));
                const indexDocument = jasmine.createSpy('indexDocument').and.callFake(() =>
                    indexingFails ? Promise.reject(new Error('Index unavailable')) : Promise.resolve()
                );
                const catalogApi = getCatalogApi({ storeClient: { attachOffering: attachOffering, postCreateOffering: postCreateOffering } }, {}, {}, {}, {
                    indexDocument: indexDocument
                });
                const offering = { id: 'offer-1', lifecycleStatus: 'Active', category: [{ id: 'cat-1' }] };
                const req = {
                    method: 'POST', status: 201, apiUrl: '/catalog/productOffering', url: '/catalog/catalog/catalog-1/productOffering',
                    body: offering, user: user
                };
                catalogApi.executePostValidation(req, function(err) {
                    expect(err).toBe(null);
                    expect(attachOffering).not.toHaveBeenCalled();
                    expect(postCreateOffering).toHaveBeenCalledWith(offering, user, jasmine.any(Function));
                    expect(indexDocument).toHaveBeenCalledWith('offering', offering.id, {
                        relatedParty: user.partyId, catalog: 'catalog-1', lifecycleStatus: 'Active', category: ['cat-1']
                    });
                    expect(req.body).toBe(offering);
                    done();
                });
            });
        });

        it('should send offering post-update when the request is a product offering update', function(done) {
            var req = {
                method: 'PATCH',
                url: '/productOffering/1',
                apiUrl: '/catalog/productOffering/1',
                body: body,
                user: user
            };
            testPostValidation(
                req,
                (storeMock) => {
                    expect(storeMock.attachProduct).not.toHaveBeenCalled();
                    expect(storeMock.attachOffering).not.toHaveBeenCalled();
                    expect(storeMock.postUpdateOffering).toHaveBeenCalledWith(body, user, jasmine.any(Function));
                    expect(storeMock.attachUpgradedProduct).not.toHaveBeenCalled();
                },
                done
            );
        });

        it('should create catalog indexes when a new catalog has been created', function(done) {
            var req = {
                method: 'POST',
                url: '/catalog/',
                body: body,
                user: user
            };

            testPostValidation(
                req,
                (storeMock) => {
                    expect(storeMock.attachProduct).not.toHaveBeenCalled();
                    expect(storeMock.attachOffering).not.toHaveBeenCalled();
                    expect(storeMock.postUpdateOffering).not.toHaveBeenCalled();
                    expect(storeMock.attachUpgradedProduct).not.toHaveBeenCalled();
                },
                done
            );
        });

        it('should add root categories without parentId to the default catalog', function(done) {
            const req = {
                method: 'POST',
                apiUrl: '/category',
                body: {
                    id: 'cat-1',
                    href: 'http://example.com/category/cat-1',
                    name: 'Category 1',
                    isRoot: true
                }
            };

            const existingCategory = {
                id: 'existing-cat',
                href: 'http://example.com/category/existing-cat',
                name: 'Existing category'
            };

            let updatePayload = null;

            const retrieveScope = nock(serverUrl)
                .get(defaultCatalogPath)
                .reply(200, { category: [existingCategory] });
            const updateScope = nock(serverUrl)
                .patch(defaultCatalogPath, (payload) => {
                    updatePayload = payload;
                    return true;
                })
                .reply(200, {});

            testPostValidation(
                req,
                () => {
                    expect(retrieveScope.isDone()).toBe(true);
                    expect(updateScope.isDone()).toBe(true);
                    expect(updatePayload).toEqual({
                        category: [
                            existingCategory,
                            {
                                id: 'cat-1',
                                href: 'http://example.com/category/cat-1',
                                name: 'Category 1'
                            }
                        ]
                    });
                },
                done
            );
        });

        it('should not add non-root categories to the default catalog', function(done) {
            const req = {
                method: 'POST',
                apiUrl: '/category',
                body: {
                    id: 'cat-child',
                    href: 'http://example.com/category/cat-child',
                    name: 'Category child',
                    isRoot: false,
                    parentId: 'cat-parent'
                }
            };

            const retrieveScope = nock(serverUrl)
                .get(defaultCatalogPath)
                .reply(200, { category: [] });

            testPostValidation(
                req,
                () => {
                    expect(retrieveScope.isDone()).toBe(false);
                },
                done
            );
        });

        it('should remove categories from the default catalog when category status is retired', function(done) {
            const req = {
                method: 'PATCH',
                apiUrl: '/category/cat-1',
                body: {
                    id: 'cat-1',
                    lifecycleStatus: 'ReTiReD'
                }
            };

            const existingCategory = {
                id: 'existing-cat',
                href: 'http://example.com/category/existing-cat',
                name: 'Existing category'
            };
            const retiredCategory = {
                id: 'cat-1',
                href: 'http://example.com/category/cat-1',
                name: 'Category 1'
            };

            let updatePayload = null;

            const retrieveScope = nock(serverUrl)
                .get(defaultCatalogPath)
                .reply(200, { category: [existingCategory, retiredCategory] });
            const updateScope = nock(serverUrl)
                .patch(defaultCatalogPath, (payload) => {
                    updatePayload = payload;
                    return true;
                })
                .reply(200, {});

            testPostValidation(
                req,
                () => {
                    expect(retrieveScope.isDone()).toBe(true);
                    expect(updateScope.isDone()).toBe(true);
                    expect(updatePayload).toEqual({
                        category: [existingCategory]
                    });
                },
                done
            );
        });

        it('should remove categories from the default catalog when category status is obsolete', function(done) {
            const req = {
                method: 'PATCH',
                apiUrl: '/category/cat-1',
                body: {
                    id: 'cat-1',
                    lifecycleStatus: 'ObSoLeTe'
                }
            };

            const existingCategory = {
                id: 'existing-cat',
                href: 'http://example.com/category/existing-cat',
                name: 'Existing category'
            };
            const obsoleteCategory = {
                id: 'cat-1',
                href: 'http://example.com/category/cat-1',
                name: 'Category 1'
            };

            let updatePayload = null;

            const retrieveScope = nock(serverUrl)
                .get(defaultCatalogPath)
                .reply(200, { category: [obsoleteCategory, existingCategory] });
            const updateScope = nock(serverUrl)
                .patch(defaultCatalogPath, (payload) => {
                    updatePayload = payload;
                    return true;
                })
                .reply(200, {});

            testPostValidation(
                req,
                () => {
                    expect(retrieveScope.isDone()).toBe(true);
                    expect(updateScope.isDone()).toBe(true);
                    expect(updatePayload).toEqual({
                        category: [existingCategory]
                    });
                },
                done
            );
        });

        it('should not remove categories from the default catalog when category status is not retired or obsolete', function(done) {
            const req = {
                method: 'PATCH',
                apiUrl: '/category/cat-1',
                body: {
                    id: 'cat-1',
                    lifecycleStatus: 'active'
                }
            };

            const retrieveScope = nock(serverUrl)
                .get(defaultCatalogPath)
                .reply(200, { category: [] });

            testPostValidation(
                req,
                () => {
                    expect(retrieveScope.isDone()).toBe(false);
                },
                done
            );
        });

        it('should preserve the version update response without a store attachment', function(done) {
            const req = {
                method: 'PATCH',
                apiUrl: '/productSpecification/1',
                reqBody: versionUpdate,
                body: body,
                user: user
            };
            testPostValidation(req, (storeMock) => {
                expect(storeMock.attachProduct).not.toHaveBeenCalled();
                expect(storeMock.attachUpgradedProduct).not.toHaveBeenCalled();
                expect(storeMock.postUpdateProduct).toHaveBeenCalledWith(body, user, jasmine.any(Function));
                expect(req.body).toBe(body);
            }, done);
        });

        it('should send post-update for an ordinary product PATCH', function(done) {
            var req = {
                method: 'PATCH',
                url: '/productSpecification/1',
                apiUrl: '/catalog/productSpecification/1',
                reqBody: body,
                body: body,
                user: user
            };

            testPostValidation(
                req,
                (storeMock) => {
                    expect(storeMock.postUpdateProduct).toHaveBeenCalledWith(body, user, jasmine.any(Function));
                    expect(storeMock.attachProduct).not.toHaveBeenCalled();
                    expect(storeMock.attachOffering).not.toHaveBeenCalled();
                    expect(storeMock.postUpdateOffering).not.toHaveBeenCalled();
                    expect(storeMock.attachUpgradedProduct).not.toHaveBeenCalled();
                },
                done
            );
        });

        it('should remove deleted product characteristics from related price components and constraints', function(done) {
            const removedCharacteristic = {
                id: 'characteristic-1',
                name: 'Removed characteristic'
            };
            const remainingCharacteristic = {
                id: 'characteristic-2',
                name: 'Remaining characteristic'
            };
            const req = {
                method: 'PATCH',
                apiUrl: '/productSpecification/product-1',
                reqBody: versionUpdate,
                body: {
                    id: 'product-1'
                },
                user: user,
                extraData: {
                    productSpecificationId: 'product-1',
                    removedProductSpecCharacteristicIds: [removedCharacteristic.id]
                }
            };

            const offeringsScope = nock(serverUrl)
                .get('/api/productOffering')
                .query({
                    'productSpecification.id': 'product-1',
                    limit: '100',
                    offset: '0'
                })
                .reply(200, [{
                    productOfferingPrice: [{ id: 'plan-1' }, { id: 'plan-2' }]
                }]);
            const pricePlansScope = nock(serverUrl)
                .get('/api/productOfferingPrice')
                .query({ id: 'plan-1,plan-2', limit: '2' })
                .reply(200, [{
                    id: 'plan-1',
                    bundledPopRelationship: [{ id: 'component-1' }, { id: 'component-2' }],
                    popRelationship: [{ id: 'constraint-1', relationshipType: 'constraint' }, {
                        id: 'discount-1',
                        relationshipType: 'discount'
                    }]
                }, {
                    id: 'plan-2',
                    bundledPopRelationship: [{ id: 'component-1' }],
                    popRelationship: [{ id: 'constraint-1', relationshipType: 'constraint' }]
                }]);
            const relatedPricesScope = nock(serverUrl)
                .get('/api/productOfferingPrice')
                .query({ id: 'component-1,component-2,constraint-1', limit: '3' })
                .reply(200, [{
                    id: 'component-1',
                    prodSpecCharValueUse: [removedCharacteristic, remainingCharacteristic]
                }, {
                    id: 'component-2',
                    prodSpecCharValueUse: [remainingCharacteristic]
                }, {
                    id: 'constraint-1',
                    priceType: 'constraint',
                    prodSpecCharValueUse: [removedCharacteristic]
                }]);
            const componentUpdateScope = nock(serverUrl)
                .patch('/api/productOfferingPrice/component-1', {
                    prodSpecCharValueUse: [remainingCharacteristic]
                })
                .reply(200, {});
            const constraintUpdateScope = nock(serverUrl)
                .patch('/api/productOfferingPrice/constraint-1', {
                    prodSpecCharValueUse: []
                })
                .reply(200, {});

            testPostValidation(
                req,
                () => {
                    expect(offeringsScope.isDone()).toBe(true);
                    expect(pricePlansScope.isDone()).toBe(true);
                    expect(relatedPricesScope.isDone()).toBe(true);
                    expect(componentUpdateScope.isDone()).toBe(true);
                    expect(constraintUpdateScope.isDone()).toBe(true);
                },
                done
            );
        });
    });

    describe('API Error handler', function() {
        var body = {
            id: '1'
        };

        var user = {
            username: 'test'
        };

        var versionUpdate = {
            version: '1.1',
            productSpecCharacteristic: []
        };

        var testErrorHandler = function(req, validator, done) {
            var callCallback = (a, b, cb) => {
                cb(null);
            };

            var storeMethods = ['rollbackProduct', 'rollbackProductUpgrade'];
            var storeClientMock = jasmine.createSpyObj('storeClient', storeMethods);

            storeMethods.forEach((method) => {
                storeClientMock[method].and.callFake(callCallback);
            });

            var storeClient = {
                storeClient: storeClientMock
            };

            var catalogApi = getCatalogApi(storeClient, {}, {}, {}, {});

            catalogApi.handleAPIError(req, function(err) {
                expect(err).toBe(null);
                validator(storeClientMock);
                done();
            });
        };

        it('should just call the callback if the error was not related to products', function(done) {
            var req = {
                method: 'POST',
                apiUrl: '/catalog/'
            };

            testErrorHandler(
                req,
                (storeMock) => {
                    expect(storeMock.rollbackProduct).not.toHaveBeenCalled();
                    expect(storeMock.rollbackProductUpgrade).not.toHaveBeenCalled();
                },
                done
            );
        });

        it('should preserve API failures without a version update rollback', function(done) {
            const req = {
                method: 'PATCH',
                apiUrl: '/productSpecification/1',
                reqBody: JSON.stringify(versionUpdate),
                user: user
            };
            testErrorHandler(req, (storeMock) => {
                expect(storeMock.rollbackProduct).not.toHaveBeenCalled();
                expect(storeMock.rollbackProductUpgrade).not.toHaveBeenCalled();
            }, done);
        });

        it('should preserve API failures without a product creation rollback', function(done) {
            var req = {
                method: 'POST',
                apiUrl: '/productSpecification',
                reqBody: JSON.stringify(body),
                user: user
            };

            testErrorHandler(
                req,
                (storeMock) => {
                    expect(storeMock.rollbackProduct).not.toHaveBeenCalled();
                    expect(storeMock.rollbackProductUpgrade).not.toHaveBeenCalled();
                },
                done
            );
        });

    });

    describe('checkOfferingLaunch', function() {
        const protocol = config.endpoints.catalog.appSsl ? 'https' : 'http';
        const serverUrl = protocol + '://' + config.endpoints.catalog.host + ':' + config.endpoints.catalog.port;
        const apiBase = '/api';

        const productSpecId = 'urn:ngsi-ld:product-specification:launch-check';
        const organizationId = 'urn:ngsi-ld:organization:launch-check';

        var getCatalogApiSimple = function(partyClient, jwt, x509Certificate) {
            return getCatalogApi(
                {},
                { hasOrganizationCountry: realTmfUtils.hasOrganizationCountry },
                {},
                null,
                null,
                null,
                null,
                partyClient,
                jwt,
                x509Certificate
            );
        };

        const buildOffering = function(offeringId) {
            return {
                id: offeringId,
                lifecycleStatus: 'active',
                name: 'Test Offering',
                productSpecification: { id: productSpecId },
                relatedParty: [{
                    id: organizationId,
                    role: 'Seller',
                    '@referredType': 'Organization'
                }]
            };
        };

        const buildProductSpec = function(options) {
            options = options || {};
            const productSpec = {
                id: productSpecId,
                attachment: [{
                    name: 'Profile Picture',
                    attachmentType: 'image/png',
                    url: 'https://example.com/image.png'
                }]
            };
            if (!options.withoutComplianceCredential) {
                productSpec.productSpecCharacteristic = [{
                    name: 'Compliance:VC',
                    productSpecCharacteristicValue: [{
                        value: options.complianceToken || 'signed-compliance-credential'
                    }]
                }];
                if (options.additionalToken) {
                    productSpec.productSpecCharacteristic[0].productSpecCharacteristicValue.push({
                        value: options.additionalToken
                    });
                }
            }
            return productSpec;
        };

        const buildOrganization = function(status) {
            const organization = {
                partyCharacteristic: [{ name: 'country', value: 'BE' }]
            };
            if (status !== undefined) {
                organization.status = status;
            }
            return organization;
        };

        const testLaunchCheck = function(
            offering,
            productSpec,
            organization,
            expectedErrors,
            done,
            verifierOptions
        ) {
            verifierOptions = verifierOptions || {};
            const complianceVerifier = buildComplianceVerifier(productSpecId, verifierOptions);

            nock(serverUrl)
                .get(apiBase + '/productOffering/' + offering.id)
                .reply(200, offering);
            nock(serverUrl)
                .get(apiBase + '/productSpecification/' + productSpecId)
                .reply(200, productSpec);

            const getOrganization = jasmine.createSpy('getOrganization').and.returnValue(Promise.resolve({
                body: organization
            }));
            const catalogApi = getCatalogApiSimple(
                { getOrganization: getOrganization },
                complianceVerifier.jwt,
                complianceVerifier.x509Certificate
            );
            const req = { params: { id: offering.id } };
            const res = {
                status: jasmine.createSpy('status').and.callFake(function() { return res; }),
                json: jasmine.createSpy('json').and.callFake(function(body) {
                    expect(res.status).not.toHaveBeenCalled();
                    expect(body).toEqual({ canBeLaunched: expectedErrors.length === 0, errors: expectedErrors });
                    if (verifierOptions.assertVerifier) {
                        verifierOptions.assertVerifier(complianceVerifier);
                    }
                    done();
                })
            };

            catalogApi.checkOfferingLaunch(req, res);
        };

        it('should return canBeLaunched true when all launch requirements are met', function(done) {
            var offeringId = 'urn:offering:42';
            testLaunchCheck(
                buildOffering(offeringId),
                buildProductSpec(),
                buildOrganization('validated'),
                [],
                done,
                {
                    assertVerifier: function(complianceVerifier) {
                        expect(complianceVerifier.jwt.verify).toHaveBeenCalledWith(
                            'signed-compliance-credential',
                            COMPLIANCE_CERTIFICATE_PEM,
                            jasmine.objectContaining({ algorithms: ['RS256'] })
                        );
                        expect(complianceVerifier.x509Certificate).toHaveBeenCalledWith(
                            COMPLIANCE_CERTIFICATE_PEM
                        );
                    }
                }
            );
        });

        it('should accept gx:labelLevel and the verifiableCredential JWT property', function(done) {
            var offeringId = 'urn:offering:gx-label-level';
            testLaunchCheck(
                buildOffering(offeringId),
                buildProductSpec(),
                buildOrganization('validated'),
                [],
                done,
                {
                    credentialProperty: 'verifiableCredential',
                    label: 'PP'
                }
            );
        });

        it('should accept the compliance credential directly in the JWT payload', function(done) {
            var offeringId = 'urn:offering:direct-compliance-payload';
            testLaunchCheck(
                buildOffering(offeringId),
                buildProductSpec(),
                buildOrganization('validated'),
                [],
                done,
                {
                    directCredentialPayload: true,
                    types: ['VerifiableCredential', 'gx.labelcredential.w3c.2']
                }
            );
        });

        it('should accept an organization without status when the seller is defined in the offering', function(done) {
            var offeringId = 'urn:offering:no-org-status';
            testLaunchCheck(buildOffering(offeringId), buildProductSpec(), buildOrganization(undefined), [], done);
        });

        it('should ignore a product specification seller when the offering has no seller', function(done) {
            var offeringId = 'urn:offering:no-offering-seller';
            const offering = buildOffering(offeringId);
            delete offering.relatedParty;
            const productSpec = buildProductSpec();
            productSpec.relatedParty = [{
                id: organizationId,
                role: 'Seller',
                '@referredType': 'Organization'
            }];
            testLaunchCheck(offering, productSpec, buildOrganization('validated'), ['missingSellerOrganization'], done);
        });

        it('should ignore a seller that is not an organization', function(done) {
            var offeringId = 'urn:offering:individual-seller';
            const offering = buildOffering(offeringId);
            offering.relatedParty = [{
                id: 'urn:ngsi-ld:individual:seller',
                role: 'Seller',
                '@referredType': 'Individual'
            }];
            testLaunchCheck(offering, buildProductSpec(), buildOrganization('validated'), ['missingSellerOrganization'], done);
        });

        it('should return canBeLaunched false when the product specification has no image', function(done) {
            var offeringId = 'urn:offering:no-image';
            const productSpec = buildProductSpec();
            productSpec.attachment = [{ attachmentType: 'application/pdf', url: 'https://example.com/manual.pdf' }];
            testLaunchCheck(buildOffering(offeringId), productSpec, buildOrganization('validated'), ['missingProfilePicture'], done);
        });

        it('should return canBeLaunched false when the profile picture has no attachment type', function(done) {
            var offeringId = 'urn:offering:image-without-type';
            const productSpec = buildProductSpec();
            delete productSpec.attachment[0].attachmentType;
            testLaunchCheck(buildOffering(offeringId), productSpec, buildOrganization('validated'), ['missingProfilePicture'], done);
        });

        it('should return canBeLaunched false when the profile picture has no URL', function(done) {
            var offeringId = 'urn:offering:image-without-url';
            const productSpec = buildProductSpec();
            delete productSpec.attachment[0].url;
            testLaunchCheck(buildOffering(offeringId), productSpec, buildOrganization('validated'), ['missingProfilePicture'], done);
        });

        it('should return canBeLaunched false when the organization has no country', function(done) {
            var offeringId = 'urn:offering:no-country';
            const organization = buildOrganization('validated');
            organization.partyCharacteristic = [{ name: 'country', value: '  ' }];
            testLaunchCheck(buildOffering(offeringId), buildProductSpec(), organization, ['missingOrganizationCountry'], done);
        });

        it('should return canBeLaunched false when the organization is initialized', function(done) {
            var offeringId = 'urn:offering:initialized-org';
            testLaunchCheck(buildOffering(offeringId), buildProductSpec(), buildOrganization(' Initialized '), ['organizationInitialized'], done);
        });

        it('should return canBeLaunched false when Compliance:VC is missing', function(done) {
            var offeringId = 'urn:offering:no-compliance-vc';
            testLaunchCheck(
                buildOffering(offeringId),
                buildProductSpec({ withoutComplianceCredential: true }),
                buildOrganization('validated'),
                ['missingComplianceCredential'],
                done
            );
        });

        it('should return canBeLaunched false when Compliance:VC contains more than one token', function(done) {
            var offeringId = 'urn:offering:multiple-compliance-vcs';
            testLaunchCheck(
                buildOffering(offeringId),
                buildProductSpec({ additionalToken: 'another-signed-compliance-credential' }),
                buildOrganization('validated'),
                ['multipleComplianceCredentials'],
                done
            );
        });

        it('should return canBeLaunched false when the compliance JWT signature is invalid', function(done) {
            var offeringId = 'urn:offering:invalid-compliance-signature';
            testLaunchCheck(
                buildOffering(offeringId),
                buildProductSpec(),
                buildOrganization('validated'),
                ['invalidSignature'],
                done,
                { verifyError: 'Invalid signature' }
            );
        });

        it('should return canBeLaunched false when the compliance JWT has no x5c certificate', function(done) {
            var offeringId = 'urn:offering:missing-compliance-certificate';
            testLaunchCheck(
                buildOffering(offeringId),
                buildProductSpec(),
                buildOrganization('validated'),
                ['missingCertificate'],
                done,
                { decoded: { header: { alg: 'RS256' }, signature: 'test-signature' } }
            );
        });

        it('should return canBeLaunched false when the compliance issuer does not match x5c', function(done) {
            var offeringId = 'urn:offering:wrong-compliance-issuer';
            testLaunchCheck(
                buildOffering(offeringId),
                buildProductSpec(),
                buildOrganization('validated'),
                ['issuerMismatch'],
                done,
                { issuer: 'did:elsi:VATES-B00000000' }
            );
        });

        it('should return canBeLaunched false when the compliance issuer is missing', function(done) {
            var offeringId = 'urn:offering:missing-compliance-issuer';
            testLaunchCheck(
                buildOffering(offeringId),
                buildProductSpec(),
                buildOrganization('validated'),
                ['missingIssuer'],
                done,
                { missingIssuer: true }
            );
        });

        it('should return canBeLaunched false when x5c has no organizationIdentifier', function(done) {
            var offeringId = 'urn:offering:missing-certificate-organization-identifier';
            testLaunchCheck(
                buildOffering(offeringId),
                buildProductSpec(),
                buildOrganization('validated'),
                ['missingCertificateOrganizationId'],
                done,
                { missingOrganizationIdentifier: true }
            );
        });

        it('should return canBeLaunched false when the compliance credential references another product', function(done) {
            var offeringId = 'urn:offering:wrong-compliance-subject';
            testLaunchCheck(
                buildOffering(offeringId),
                buildProductSpec(),
                buildOrganization('validated'),
                ['productMismatch'],
                done,
                { subjectId: 'urn:ngsi-ld:product-specification:other' }
            );
        });

        it('should return canBeLaunched false when the compliance label is not allowed', function(done) {
            var offeringId = 'urn:offering:invalid-compliance-label';
            testLaunchCheck(
                buildOffering(offeringId),
                buildProductSpec(),
                buildOrganization('validated'),
                ['unsupportedLabelLevel'],
                done,
                { label: 'L3' }
            );
        });

        it('should return canBeLaunched false when the compliance label is missing', function(done) {
            var offeringId = 'urn:offering:missing-compliance-label';
            testLaunchCheck(
                buildOffering(offeringId),
                buildProductSpec(),
                buildOrganization('validated'),
                ['missingLabelLevel'],
                done,
                { missingLabel: true }
            );
        });

        it('should return canBeLaunched false when the VC is not a label credential', function(done) {
            var offeringId = 'urn:offering:wrong-compliance-type';
            testLaunchCheck(
                buildOffering(offeringId),
                buildProductSpec(),
                buildOrganization('validated'),
                ['unsupportedCredentialType'],
                done,
                { types: ['VerifiableCredential'] }
            );
        });

        [
            { name: 'malformed JWT', options: { decoded: null }, errors: ['invalidCredentialFormat'] },
            { name: 'unreadable X.509 certificate', options: { invalidCertificate: true }, errors: ['invalidCertificate'] },
            {
                name: 'missing JWT signature',
                options: { decoded: { header: { alg: 'RS256', x5c: [COMPLIANCE_CERTIFICATE] }, signature: '' } },
                errors: ['missingSignature']
            },
            {
                name: 'unsupported signing algorithm',
                options: { decoded: { header: { alg: 'RS384', x5c: [COMPLIANCE_CERTIFICATE] }, signature: 'test-signature' } },
                errors: ['unsupportedSignatureAlgorithm']
            },
            { name: 'future start date', options: { jwtDates: { nbf: 4102444800 } }, errors: ['tokenNotYetValid'] },
            { name: 'expired JWT', options: { jwtDates: { exp: 0 } }, errors: ['tokenExpired'] },
            { name: 'invalid JWT date', options: { jwtDates: { exp: 'unknown' } }, errors: ['invalidCredentialFormat'] },
            {
                name: 'missing subject without errors for its dependent fields',
                options: { missingSubject: true },
                errors: ['missingCredentialSubject']
            },
            {
                name: 'independent signed claim errors',
                options: { missingIssuer: true, types: [], subjectId: null, missingLabel: true, jwtDates: { exp: 0 } },
                errors: ['tokenExpired', 'missingIssuer', 'missingCredentialType', 'missingCredentialProductId', 'missingLabelLevel']
            }
        ].forEach(({ name, options, errors }) => {
            it('should report ' + name, function(done) {
                testLaunchCheck(buildOffering('launch-check'), buildProductSpec(), buildOrganization(), errors, done, options);
            });
        });

        it('should report independent product and seller failures together', function(done) {
            const product = buildProductSpec({ withoutComplianceCredential: true });
            product.attachment = [];
            const seller = buildOrganization('initialized');
            seller.partyCharacteristic = [];
            testLaunchCheck(buildOffering('launch-check'), product, seller, [
                'missingProfilePicture', 'missingComplianceCredential', 'missingOrganizationCountry', 'organizationInitialized'
            ], done);
        });

        it('should report duplicate Compliance:VC characteristics as multiple credentials', function(done) {
            const product = buildProductSpec();
            product.productSpecCharacteristic.push(product.productSpecCharacteristic[0]);
            testLaunchCheck(buildOffering('launch-check'), product, buildOrganization(), ['multipleComplianceCredentials'], done);
        });

        it('should check the seller when the product reference is missing', function(done) {
            const offering = buildOffering('launch-check');
            delete offering.productSpecification;
            testLaunchCheck(offering, buildProductSpec(), buildOrganization('initialized'), [
                'missingProductSpecificationId', 'organizationInitialized'
            ], done);
        });

        it('should return an error when the offering cannot be retrieved', function(done) {
            var offeringId = 'urn:offering:notfound';

            nock(serverUrl)
                .get(apiBase + '/productOffering/' + offeringId)
                .reply(404, {});

            var catalogApi = getCatalogApiSimple();

            var req = { params: { id: offeringId } };
            var res = {
                status: jasmine.createSpy('status').and.callFake(function(code) {
                    expect(code).toBe(404);
                    return res;
                }),
                json: jasmine.createSpy('json').and.callFake(function(body) {
                    expect(res.status).toHaveBeenCalledWith(404);
                    expect(body.error).toBeDefined();
                    done();
                })
            };

            catalogApi.checkOfferingLaunch(req, res);
        });
    });
});
