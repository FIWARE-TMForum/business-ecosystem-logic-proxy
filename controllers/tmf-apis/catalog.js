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

const async = require('async')
const axios = require('axios')
const config = require('./../../config')
const { complianceValidationCache } = require('./../../lib/complianceValidationCache')
const { X509Certificate } = require('crypto')
const deepcopy = require('deepcopy')
const equal = require('deep-equal')
const { indexes } = require('./../../lib/indexes')
const jwt = require('jsonwebtoken')
const logger = require('./../../lib/logger').logger.getLogger('TMF')
const partyClient = require('./../../lib/party').partyClient
const rssClient = require('./../../lib/rss').rssClient
const storeClient = require('./../../lib/store').storeClient
const tmfUtils = require('./../../lib/tmfUtils')
const url = require('url')
const utils = require('./../../lib/utils')
const { parse } = require('path')
const searchEngine = require('../../lib/search').searchEngine

// Valid NGSI-LD ID that matches no entity, used when an external search returns no results
const EMPTY_SEARCH_ID = 'urn:ngsi-ld:search:no-results'
const { createSpecificationLifecycleFilter } = require('./../../lib/specificationLifecycleFilter')

var LIFE_CYCLE = 'lifecycleStatus';

var ACTIVE_STATE = 'active';
var LAUNCHED_STATE = 'launched';
var RETIRED_STATE = 'retired';
var OBSOLETE_STATE = 'obsolete';
const PRICE_COMPONENT_QUERY_BATCH_SIZE = 10;
const PRICE_PLAN_QUERY_PAGE_SIZE = 100;
const CATALOG_OFFERINGS_PAGE_SIZE = 100;
const CONSTRAINT_PRICE_TYPE = 'constraint';
const INVALID_FREE_PLAN = {
    status: 422,
    message: 'A one-time charge of 0 must be the only component in the price plan.'
};

// Validator to check user permissions for accessing TMForum resources
const catalog = (function() {
    const lifecycleFilter = createSpecificationLifecycleFilter('productSpecification');
    //////////////////////////////////////////////////////////////////////////////////////////////
    /////////////////////////////////////////// COMMON ///////////////////////////////////////////
    //////////////////////////////////////////////////////////////////////////////////////////////

    const offeringsPattern = new RegExp('/productOffering/?$');
    const catalogOfferingsPattern = new RegExp('/catalog/[^/]+/productOffering/?');
    const catalogOfferingPattern = new RegExp('/catalog/[^/]+/productOffering/[^/]+/?');
    const offeringPattern = new RegExp('/productOffering/[^/]+/?$');
    const pricePattern = new RegExp('/productOfferingPrice/?$');
    const productsPattern = new RegExp('/productSpecification/?$');
    const productPattern = new RegExp('/productSpecification/[^/]+/?$');
    const categoryPattern = new RegExp('/category/[^/]+/?$');
    const categoriesPattern = new RegExp('/category/?$');
    const catalogsPattern = new RegExp('/catalog/?$');
    const LAUNCH_ERROR = Object.freeze({
        MISSING_OFFERING: 'missingOffering',
        UNSUPPORTED_BUNDLE: 'unsupportedBundle',
        LAUNCH_VALIDATION_UNAVAILABLE: 'launchValidationUnavailable',
        MISSING_PRODUCT_SPECIFICATION_ID: 'missingProductSpecificationId',
        PRODUCT_SPECIFICATION_UNAVAILABLE: 'productSpecificationUnavailable',
        MISSING_PROFILE_PICTURE: 'missingProfilePicture',
        MISSING_SELLER_ORGANIZATION: 'missingSellerOrganization',
        SELLER_ORGANIZATION_UNAVAILABLE: 'sellerOrganizationUnavailable',
        MISSING_ORGANIZATION_COUNTRY: 'missingOrganizationCountry',
        ORGANIZATION_INITIALIZED: 'organizationInitialized',
        MISSING_COMPLIANCE_CREDENTIAL: 'missingComplianceCredential',
        MULTIPLE_COMPLIANCE_CREDENTIALS: 'multipleComplianceCredentials',
        INVALID_CREDENTIAL_FORMAT: 'invalidCredentialFormat',
        MISSING_CERTIFICATE: 'missingCertificate',
        INVALID_CERTIFICATE: 'invalidCertificate',
        MISSING_SIGNATURE: 'missingSignature',
        INVALID_SIGNATURE: 'invalidSignature',
        UNSUPPORTED_SIGNATURE_ALGORITHM: 'unsupportedSignatureAlgorithm',
        TOKEN_NOT_YET_VALID: 'tokenNotYetValid',
        TOKEN_EXPIRED: 'tokenExpired',
        MISSING_CREDENTIAL_SUBJECT: 'missingCredentialSubject',
        MISSING_ISSUER: 'missingIssuer',
        ISSUER_MISMATCH: 'issuerMismatch',
        MISSING_CERTIFICATE_ORGANIZATION_ID: 'missingCertificateOrganizationId',
        MISSING_CREDENTIAL_TYPE: 'missingCredentialType',
        UNSUPPORTED_CREDENTIAL_TYPE: 'unsupportedCredentialType',
        MISSING_CREDENTIAL_PRODUCT_ID: 'missingCredentialProductId',
        PRODUCT_MISMATCH: 'productMismatch',
        MISSING_LABEL_LEVEL: 'missingLabelLevel',
        UNSUPPORTED_LABEL_LEVEL: 'unsupportedLabelLevel'
    });
    const allowedComplianceLabels = ['BL', 'P', 'PP'];
    const allowedComplianceCredentialTypes = new Set([
        'gx:labelcredential',
        'gx.labelcredential.w3c.2'
    ]);
    const complianceIssuerPrefix = 'did:elsi:';
    const allowedProductImageTypes = new Set([
        'image/svg+xml',
        'image/png',
        'image/jpeg',
        'image/gif'
    ]);

    const isProductProfilePicture = function(attachment) {
        return attachment &&
            typeof attachment.name === 'string' &&
            attachment.name.trim().toLowerCase() === 'profile picture';
    };

    const hasAllowedProductImageType = function(attachment) {
        return typeof attachment.attachmentType === 'string' &&
            allowedProductImageTypes.has(attachment.attachmentType.trim().toLowerCase());
    };

    const retrieveAsset = function(assetPath, callback) {
        if (!assetPath.startsWith('/')) {
            assetPath = `/${assetPath}`;
        }

        const uri = utils.getAPIURL(
            config.endpoints.catalog.appSsl,
            config.endpoints.catalog.host,
            config.endpoints.catalog.port,
            `${config.endpoints.catalog.apiPath}${assetPath}`
        );

        axios.get(uri).then((response) => {
            callback(null, {
                status: response.status,
                body: response.data
            });

        }).catch((err) => {
            console.log(err)
            let status = 400;
            if (err.response && err.response.status) {
                status = err.response.status;
            }
            callback({
                status: status
            });
        })
    };

    const retrieveAssetAsync = function(assetPath) {
        return new Promise((resolve, reject) => {
            retrieveAsset(assetPath, function(err, result) {
                if (err) {
                    return reject(err);
                }
                resolve(result);
            });
        });
    };

    const getDependencySpecs = function (endpoint, path, refs, fields, callback){

        const specPath = `/${path}?id=${tmfUtils.refsToQuery(refs)}&fields=${fields}`
        const uri = utils.getAPIURL(
            endpoint.appSsl,
            endpoint.host,
            endpoint.port,
            `${endpoint.apiPath}${specPath}`
        );
        axios.get(uri).then((response) => {
            callback(null, {
                status: response.status,
                body: response.data
            });

        }).catch((err) => {
            callback({
                status: err.status
            });
        })
    }

    const retrieveCatalog = function(catalogId, callback) {
        const catalogPath = `/catalog/${catalogId}`

        retrieveAsset(catalogPath, (err, response) => {
            if (err) {
                callback({
                    status: 422,
                    message: 'The attached catalog cannot be read or does not exist'
                });
            } else {
                callback(err, response);
            }
        });
    }

    const getCatalogOfferingPathInfo = function(req) {
        if (!req.apiUrl && !req.path) {
            return null
        }

        const requestPath = req.path || req.apiUrl.split('?')[0]
        const pathParts = requestPath.split('/')

        if (
            pathParts.length >= 5 &&
            pathParts[1] === config.endpoints.catalog.path &&
            pathParts[2] === 'catalog' &&
            pathParts[4] === 'productOffering'
        ) {
            return {
                catalogId: pathParts[3],
                resourcePath: '/' + pathParts.slice(4).join('/')
            }
        }

        return null
    }

    const getCategoryIds = function(catalog) {
        if (!catalog.category) {
            return []
        }

        return catalog.category.map((category) => {
            return category.id
        })
    }

    const getQueryString = function(apiUrl) {
        const queryStart = apiUrl.indexOf('?')

        if (queryStart < 0) {
            return ''
        }

        return apiUrl.substring(queryStart + 1)
    }

    const addCategoryFilter = function(queryString, categoryIds) {
        if (categoryIds.length === 0) {
            return queryString
        }

        const categoryFilter = categoryIds.join(',')

        if (!queryString) {
            return 'category=' + categoryFilter
        }

        const queryParts = queryString.split('&').filter((part) => {
            return part.length > 0
        })
        const remainingParts = []
        let categoryPart = null

        queryParts.forEach((part) => {
            const keyValue = part.split('=')

            if (keyValue[0] === 'category') {
                categoryPart = part
            } else {
                remainingParts.push(part)
            }
        })

        if (categoryPart == null) {
            return queryString + '&category=' + categoryFilter
        }

        const requestedCategories = categoryPart.split('=')[1].split(',')
        const categoryIntersection = requestedCategories.filter((categoryId) => {
            return categoryIds.indexOf(categoryId) >= 0
        })

        return ['category=' + categoryIntersection.join(',')].concat(remainingParts).join('&')
    }

    const rewriteCatalogOfferingQuery = function(req, callback) {
        const pathInfo = getCatalogOfferingPathInfo(req)

        if (pathInfo == null) {
            return callback(null)
        }

        retrieveCatalog(pathInfo.catalogId, (err, response) => {
            if (err) {
                return callback(err)
            }

            const queryString = addCategoryFilter(getQueryString(req.apiUrl), getCategoryIds(response.body))
            req.apiUrl = '/catalog' + pathInfo.resourcePath + (queryString ? '?' + queryString : '')
            callback(null)
        })
    }

    const isCatalogListRequest = function(req) {
        return catalogsPattern.test(req.path) || catalogsPattern.test(req.apiUrl)
    }

    const hasRelatedPartyFilter = function(req) {
        const query = req.query || {}

        for (const key of Object.keys(query)) {
            if (key.indexOf('relatedParty') === 0) {
                return true
            }
        }

        return false
    }

    const isLaunchedCatalogQuery = function(req) {
        const query = req.query || {}
        const lifecycleStatus = query[LIFE_CYCLE]

        return lifecycleStatus != null && String(lifecycleStatus).toLowerCase() === LAUNCHED_STATE
    }

    const hasCatalogOffers = function(catalog) {
        const categoryIds = getCategoryIds(catalog)
        const catalogId = catalog.id || catalog.href || 'unknown'

        if (categoryIds.length === 0) {
            logger.debug('Catalog launched-offer filter rejected catalog ' + catalogId + ': no categories')
            return Promise.resolve(false)
        }

        const offersPath = '/productOffering?category=' + categoryIds.join(',') + '&lifecycleStatus=Launched&limit=1'
        logger.debug('Catalog launched-offer filter checking catalog ' + catalogId + ' with URL ' + offersPath)

        return new Promise((resolve, reject) => {
            retrieveAsset(offersPath, (err, result) => {
                if (err) {
                    logger.warn('Catalog launched-offer filter failed checking catalog ' + catalogId + ': status=' + (err.status || 'unknown'))
                    reject(err)
                } else {
                    const hasOffers = Array.isArray(result.body) && result.body.length > 0
                    logger.debug('Catalog launched-offer filter ' + (hasOffers ? 'accepted' : 'rejected') + ' catalog ' + catalogId + ': launchedOffers=' + (Array.isArray(result.body) ? result.body.length : 'non-list'))
                    resolve(hasOffers)
                }
            })
        })
    }

    // Retrieves the product belonging to a given offering
    const retrieveProduct = function(productId, callback) {

        const productPath = `/productSpecification/${productId}`

        retrieveAsset(productPath, function(err, response) {
            if (err) {
                callback({
                    status: 422,
                    message: 'The attached product cannot be read or does not exist'
                });
            } else {
                callback(err, response);
            }
        });
    };

    const createAsset = function(assetPath, body, callback) {
        const uri = utils.getAPIURL(
            config.endpoints.catalog.appSsl,
            config.endpoints.catalog.host,
            config.endpoints.catalog.port,
            `${config.endpoints.catalog.apiPath}${assetPath}`
        );
        axios.post(uri, body).then((response) => {
            callback(null, {
                status: response.status,
                body: response.data
            });

        }).catch((err) => {
            console.log(err)
            let status = 400;
            if (err.response && err.response.status) {
                status = err.response.status;
            }

            callback({
                status: status
            });
        })
    };

    const updateAsset = function(assetPath, body, callback) {
        const uri = utils.getAPIURL(
            config.endpoints.catalog.appSsl,
            config.endpoints.catalog.host,
            config.endpoints.catalog.port,
            `${config.endpoints.catalog.apiPath}${assetPath}`
        );

        axios.patch(uri, body).then((response) => {
            callback(null, {
                status: response.status,
                body: response.data
            });

        }).catch((err) => {
            let status = 400;
            if (err.response && err.response.status) {
                status = err.response.status;
            }

            callback({
                status: status
            });
        })
    };

    const deleteAssetAsync = function(assetPath) {
        const uri = utils.getAPIURL(
            config.endpoints.catalog.appSsl,
            config.endpoints.catalog.host,
            config.endpoints.catalog.port,
            `${config.endpoints.catalog.apiPath}${assetPath}`
        );

        return axios.delete(uri);
    };

    const checkAssetStatus = function(assetBody, validStates) {
        return LIFE_CYCLE in assetBody && validStates.indexOf(assetBody[LIFE_CYCLE].toLowerCase()) >= 0;
    };

    // The request is directly allowed without extra validation required
    var validateAllowed = function(req, callback) {
        callback(null);
    };

    const catalogPathFromOfferingUrl = function(offeringUrl) {
        const result = offeringUrl.split('/')
        return `/catalog/${result[3]}`
    };

    const validateOfferingFields = function(previousBody, newBody) {
        var fixedFields = ['isBundle', 'productSpecification', 'bundledProductOffering'];
        var modified = null;

        for (var i = 0; i < fixedFields.length && modified == null; i++) {
            var field = fixedFields[i];
            if (newBody[field] && !equal(newBody[field], previousBody[field])) {
                modified = field;
            }
        }
        return modified;
    };

    const validateOfferingCatalog = function(
        req,
        offeringPath,
        validStates,
        newBody,
        errorMessageStateCatalog,
        callback
    ) {
        // Retrieve the catalog
        var catalogPath = catalogPathFromOfferingUrl(offeringPath);

        retrieveAsset(catalogPath, function(err, result) {
            if (err) {
                callback({
                    status: 500,
                    message: 'The catalog attached to the offering cannot be read'
                });
            } else {
                const catalog = result.body;

                // Check that tht catalog is in an appropriate state
                if (checkAssetStatus(catalog, validStates)) {
                    callback(null);
                } else {
                    callback({
                        status: 400,
                        message: errorMessageStateCatalog
                    });
                }
            }
        });
    };

    const validateAssetPermissions = function(
        req,
        asset,
        validStates,
        errorMessageStateProduct,
        userNotAllowedMsg,
        callback
    ) {
        // Check that the user is the owner of the asset
        // Offerings don't include a relatedParty field, so for bundles it is needed to retrieve the product
        const ownerHandler = function(req, asset, hdlrCallback) {
            if (!asset.relatedParty) {
                retrieveProduct(asset.productSpecification.id, function(err, result) {
                    var isOwner = false;
                    if (!err) {
                        const product = result.body;
                        isOwner = tmfUtils.isOwner(req, product);
                    }
                 
                    hdlrCallback(isOwner);
                });
            } else {
                hdlrCallback(tmfUtils.isOwner(req, asset));
            }
        };

        ownerHandler(req, asset, function(isOwner) {
            if (isOwner) {
                // States are only checked when the offering is being created
                // or when the offering is being launched

                if (validStates !== null) {
                    // Check that the product is in an appropriate state
                    if (checkAssetStatus(asset, validStates)) {
                        callback(null);
                    } else {
                        callback({
                            status: 400,
                            message: errorMessageStateProduct
                        });
                    }
                } else {
                    // When the offering is not being created or launched, the states must not be checked
                    // and we can call the callback after checking that the user is the owner of the attached
                    // product
                    callback(null);
                }
            } else {
                callback({
                    status: 403,
                    message: userNotAllowedMsg
                });
            }
        });
    };

    const attachCatalogCategory = function(req, offeringPath, offeringBody, callback) {
        var catalogPath = catalogPathFromOfferingUrl(offeringPath);

        retrieveAsset(catalogPath, function(err, result) {
            if (err) {
                callback({
                    status: 500,
                    message: 'The catalog attached to the offering cannot be read'
                });
            } else {
                const catalog = result.body;
                if (catalog.category && catalog.category.length > 0) {
                    if (offeringBody.category) {
                        if (!offeringBody.category.some((category) => category.id === catalog.category[0].id)) {
                            offeringBody.category.push(catalog.category[0]);
                        }
                    } else {
                        offeringBody.category = [catalog.category[0]];
                    }
                    utils.updateBody(req, offeringBody);
                }
                callback(null);
            }
        })
    }

    const hasProductImage = function(productSpec) {
        if (!productSpec || !Array.isArray(productSpec.attachment)) {
            return false;
        }

        return productSpec.attachment.some((attachment) => {
            if (!isProductProfilePicture(attachment) ||
                typeof attachment.url !== 'string') {
                return false;
            }

            return hasAllowedProductImageType(attachment) &&
                attachment.url.trim().length > 0;
        });
    };

    const getSellerOrganizationId = function(offering) {
        const relatedParties = offering && Array.isArray(offering.relatedParty)
            ? offering.relatedParty
            : [];
        const sellerRole = String(config.roles.seller || 'seller').toLowerCase();
        const organizationSeller = relatedParties.find((party) => {
            if (!party || !party.id || typeof party.role !== 'string' || party.role.toLowerCase() !== sellerRole) {
                return false;
            }

            const referredType = typeof party['@referredType'] === 'string'
                ? party['@referredType'].toLowerCase()
                : '';
            return referredType === 'organization' || String(party.id).toLowerCase().includes('organization');
        });

        return organizationSeller ? organizationSeller.id : null;
    };

    const isMissingText = function(value) {
        return value == null || (typeof value === 'string' && value.trim() === '');
    };

    const getCertificateOrganizationIdentifier = function(certificate) {
        const legacyCertificate = certificate.toLegacyObject();
        const subject = legacyCertificate && legacyCertificate.subject;
        if (!subject || typeof subject !== 'object') {
            return null;
        }

        const organizationIdentifier = subject.organizationIdentifier ||
            subject['2.5.4.97'] ||
            subject['OID.2.5.4.97'];
        const values = Array.isArray(organizationIdentifier)
            ? organizationIdentifier
            : [organizationIdentifier];
        if (values.length !== 1 || typeof values[0] !== 'string') {
            return null;
        }

        const normalizedIdentifier = values[0].trim();
        return normalizedIdentifier || null;
    };

    const getIssuerIdentifier = function(payload, credential) {
        const issuerCandidates = [
            payload && payload.iss,
            credential && credential.issuer
        ];

        for (const issuer of issuerCandidates) {
            if (typeof issuer === 'string' && issuer.trim()) {
                return issuer.trim();
            }

            if (issuer && typeof issuer.id === 'string' && issuer.id.trim()) {
                return issuer.id.trim();
            }
        }

        return null;
    };

    const hasAllowedComplianceCredentialType = function(credentialTypes) {
        return credentialTypes.some((credentialType) => {
            return typeof credentialType === 'string' &&
                allowedComplianceCredentialTypes.has(credentialType.trim().toLowerCase());
        });
    };

    const getComplianceCertificate = function(chain, errors) {
        if (chain == null || (Array.isArray(chain) && isMissingText(chain[0]))) {
            errors.push(LAUNCH_ERROR.MISSING_CERTIFICATE);
            return null;
        }
        if (!Array.isArray(chain) || typeof chain[0] !== 'string') {
            errors.push(LAUNCH_ERROR.INVALID_CERTIFICATE);
            return null;
        }

        const body = chain[0].replace(/\s/g, '').match(/.{1,64}/g).join('\n');
        const pem = '-----BEGIN CERTIFICATE-----\n' + body + '\n-----END CERTIFICATE-----';
        try {
            const certificate = new X509Certificate(pem);
            return { pem, organizationId: getCertificateOrganizationIdentifier(certificate) };
        } catch (err) {
            errors.push(LAUNCH_ERROR.INVALID_CERTIFICATE);
            return null;
        }
    };

    const getComplianceClaimErrors = function(payload, productId, organizationId) {
        const errors = [];
        const now = Math.floor(Date.now() / 1000);
        if ([payload.nbf, payload.exp].some((date) => date !== undefined && !Number.isFinite(date))) {
            errors.push(LAUNCH_ERROR.INVALID_CREDENTIAL_FORMAT);
        }
        if (Number.isFinite(payload.nbf) && payload.nbf > now) {
            errors.push(LAUNCH_ERROR.TOKEN_NOT_YET_VALID);
        }
        if (Number.isFinite(payload.exp) && payload.exp <= now) {
            errors.push(LAUNCH_ERROR.TOKEN_EXPIRED);
        }

        const credential = payload.verifiableCredential || payload.vc || payload;
        const issuer = getIssuerIdentifier(payload, credential);
        if (!issuer) {
            errors.push(LAUNCH_ERROR.MISSING_ISSUER);
        } else if (organizationId && issuer !== complianceIssuerPrefix + organizationId) {
            errors.push(LAUNCH_ERROR.ISSUER_MISMATCH);
        }

        const types = Array.isArray(credential.type) ? credential.type : [credential.type];
        if (types.every(isMissingText)) {
            errors.push(LAUNCH_ERROR.MISSING_CREDENTIAL_TYPE);
        } else if (!hasAllowedComplianceCredentialType(types)) {
            errors.push(LAUNCH_ERROR.UNSUPPORTED_CREDENTIAL_TYPE);
        }

        const subject = credential.credentialSubject;
        if (!subject) {
            errors.push(LAUNCH_ERROR.MISSING_CREDENTIAL_SUBJECT);
            return errors;
        }
        if (isMissingText(subject.id)) {
            errors.push(LAUNCH_ERROR.MISSING_CREDENTIAL_PRODUCT_ID);
        } else if (productId && subject.id !== productId) {
            errors.push(LAUNCH_ERROR.PRODUCT_MISMATCH);
        }

        const label = subject['gx:labelLevel'];
        if (isMissingText(label)) {
            errors.push(LAUNCH_ERROR.MISSING_LABEL_LEVEL);
        } else if (typeof label !== 'string' || !allowedComplianceLabels.includes(label.trim().toUpperCase())) {
            errors.push(LAUNCH_ERROR.UNSUPPORTED_LABEL_LEVEL);
        }
        return errors;
    };

    const getComplianceTokenErrors = function(token, productId) {
        let decoded;
        try {
            decoded = jwt.decode(token, { complete: true });
        } catch (err) {
            return [LAUNCH_ERROR.INVALID_CREDENTIAL_FORMAT];
        }
        if (!decoded || !decoded.header || typeof decoded.header !== 'object') {
            return [LAUNCH_ERROR.INVALID_CREDENTIAL_FORMAT];
        }

        const errors = [];
        const certificate = getComplianceCertificate(decoded.header.x5c, errors);
        if (!decoded.signature) {
            errors.push(LAUNCH_ERROR.MISSING_SIGNATURE);
        }
        if (decoded.header.alg !== 'RS256') {
            errors.push(LAUNCH_ERROR.UNSUPPORTED_SIGNATURE_ALGORITHM);
        }
        const canVerifySignature = errors.length === 0;
        if (certificate && !certificate.organizationId) {
            errors.push(LAUNCH_ERROR.MISSING_CERTIFICATE_ORGANIZATION_ID);
        }
        if (!canVerifySignature) {
            return errors;
        }

        let payload;
        try {
            // Validate both time claims below so that independent errors can be reported together.
            payload = jwt.verify(token, certificate.pem, {
                algorithms: ['RS256'], ignoreNotBefore: true, ignoreExpiration: true
            });
        } catch (err) {
            return errors.concat(LAUNCH_ERROR.INVALID_SIGNATURE);
        }
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
            return errors.concat(LAUNCH_ERROR.INVALID_CREDENTIAL_FORMAT);
        }
        return errors.concat(getComplianceClaimErrors(payload, productId, certificate.organizationId));
    };

    const getComplianceCredentialErrors = function(productSpec) {
        const characteristics = Array.isArray(productSpec.productSpecCharacteristic)
            ? productSpec.productSpecCharacteristic : [];
        const credentials = characteristics.filter((characteristic) => characteristic &&
            typeof characteristic.name === 'string' && characteristic.name.trim().toLowerCase() === 'compliance:vc');
        if (credentials.length > 1) {
            return [LAUNCH_ERROR.MULTIPLE_COMPLIANCE_CREDENTIALS];
        }

        const values = credentials[0]?.productSpecCharacteristicValue;
        if (values != null && !Array.isArray(values)) {
            return [LAUNCH_ERROR.INVALID_CREDENTIAL_FORMAT];
        }
        if (values && values.length > 1) {
            return [LAUNCH_ERROR.MULTIPLE_COMPLIANCE_CREDENTIALS];
        }

        const token = values?.[0]?.value;
        if (isMissingText(token)) {
            return [LAUNCH_ERROR.MISSING_COMPLIANCE_CREDENTIAL];
        }
        if (typeof token !== 'string') {
            return [LAUNCH_ERROR.INVALID_CREDENTIAL_FORMAT];
        }
        return getComplianceTokenErrors(token.trim(), productSpec.id);
    };

    const getProductLaunchErrors = async function(offering, productSpec) {
        if (!productSpec) {
            const productId = offering.productSpecification?.id;
            if (!productId) {
                return [LAUNCH_ERROR.MISSING_PRODUCT_SPECIFICATION_ID];
            }
            try {
                const result = await retrieveAssetAsync('/productSpecification/' + productId);
                productSpec = result.body;
            } catch (err) {
                logger.warn('The product specification could not be retrieved for launch validation');
                return [LAUNCH_ERROR.PRODUCT_SPECIFICATION_UNAVAILABLE];
            }
        }
        if (!productSpec) {
            return [LAUNCH_ERROR.PRODUCT_SPECIFICATION_UNAVAILABLE];
        }

        const errors = [];
        if (!productSpec.id) {
            errors.push(LAUNCH_ERROR.MISSING_PRODUCT_SPECIFICATION_ID);
        }
        if (!hasProductImage(productSpec)) {
            errors.push(LAUNCH_ERROR.MISSING_PROFILE_PICTURE);
        }
        return errors.concat(getComplianceCredentialErrors(productSpec));
    };

    const getSellerLaunchErrors = async function(offering) {
        const organizationId = getSellerOrganizationId(offering);
        if (!organizationId) {
            return [LAUNCH_ERROR.MISSING_SELLER_ORGANIZATION];
        }

        let organization;
        try {
            const result = await partyClient.getOrganization(organizationId);
            organization = result && result.body;
        } catch (err) {
            logger.warn('The seller organization could not be retrieved for launch validation');
            return [LAUNCH_ERROR.SELLER_ORGANIZATION_UNAVAILABLE];
        }
        if (!organization) {
            return [LAUNCH_ERROR.SELLER_ORGANIZATION_UNAVAILABLE];
        }

        const errors = [];
        if (!tmfUtils.hasOrganizationCountry(organization)) {
            errors.push(LAUNCH_ERROR.MISSING_ORGANIZATION_COUNTRY);
        }
        if (String(organization.status).trim().toLowerCase() === 'initialized') {
            errors.push(LAUNCH_ERROR.ORGANIZATION_INITIALIZED);
        }
        return errors;
    };

    const canOfferingBeLaunched = async function(offering, productSpec = null) {
        if (!offering) {
            return [LAUNCH_ERROR.MISSING_OFFERING];
        }
        if (offering.isBundle) {
            return [LAUNCH_ERROR.UNSUPPORTED_BUNDLE];
        }
        try {
            const [productErrors, sellerErrors] = await Promise.all([
                getProductLaunchErrors(offering, productSpec),
                getSellerLaunchErrors(offering)
            ]);
            return productErrors.concat(sellerErrors);
        } catch (err) {
            logger.warn('The offering launch requirements could not be evaluated');
            return [LAUNCH_ERROR.LAUNCH_VALIDATION_UNAVAILABLE];
        }
    };

    const validateOffering = async function(req, offeringPath, previousBody, newBody, callback) {
        if(newBody && newBody.name !== null && newBody.name !== undefined){ // newBody.name === '' should enter here
            const errorMessage = tmfUtils.validateNameField(newBody.name, 'Product offering');
            if (errorMessage) {
                return callback({
                    status: 422,
                    message: errorMessage
                });
            }
        }else if(newBody && !previousBody){ // newBody.name is null or undefined and it is a POST request
            return callback({
                status: 422,
                message: 'Product offering name is mandatory'
            });
        }
        // Check that the offering description
        if (newBody && newBody.description) {
            const errorMessage = tmfUtils.validateDescriptionField(newBody.description, 'Product offering');
            if (errorMessage) {
                return callback({
                    status: 422,
                    message: errorMessage
                });
            }
        }

        let validStates = null;
        let errorMessageStateProduct = null;
        let errorMessageStateCatalog = null;
        const isLaunching = typeof newBody?.[LIFE_CYCLE] === 'string' &&
            newBody[LIFE_CYCLE].toLowerCase() === LAUNCHED_STATE;
        if (previousBody === null) {
            // Offering creation
            validStates = [ACTIVE_STATE, LAUNCHED_STATE];
            errorMessageStateProduct = 'Offerings can only be attached to active or launched products';
            errorMessageStateCatalog = 'Offerings can only be created in a catalog that is active or launched';
        } else if (isLaunching) {
            // Launching an existing offering
            validStates = [LAUNCHED_STATE];
            errorMessageStateProduct = 'Offerings can only be launched when the attached product is also launched';
            errorMessageStateCatalog = 'Offerings can only be launched when the attached catalog is also launched';
        }

        if (config.launchValidationEnabled && isLaunching) {
            const launchErrors = await canOfferingBeLaunched(previousBody || newBody);
            if (launchErrors.length) {
                return callback({
                    status: 403,
                    message: 'The product offering does not meet the requirements to be launched',
                    launchErrors
                });
            }
        }

        if (newBody && previousBody) {
            const modifiedField = validateOfferingFields(previousBody, newBody);

            if (modifiedField !== null) {
                return callback({
                    status: 403,
                    message: 'Field ' + modifiedField + ' cannot be modified'
                });
            }
            newBody["@schemaLocation"] = config.offeringSchema
        }

        if(newBody && newBody['category']){
            const dict = {}
            newBody['category'] = newBody['category'].filter((category) => {
                if(dict[category.id]) return false
                else{
                    dict[category.id] = 1
                    return true
                }
            })
        }
        if (newBody){
            utils.updateBody(req, newBody)
        }

        async.series(
            [],
                function(err) {
                    if (err) {
                        callback(err);
                    } else {
                        // Check if the offering is a bundle.
                        var offeringBody = previousBody || newBody;

                    var lifecycleHandler = function(err) {
                        if (err) {
                            callback(err);
                        } else if (validStates != null && catalogOfferingsPattern.test(req.apiUrl)) {
                            // This validation only need to be executed once
                            validateOfferingCatalog(
                                req,
                                offeringPath,
                                validStates,
                                newBody,
                                errorMessageStateCatalog,
                                callback
                            );
                        } else {
                            callback(null);
                        }
                    };

                    if (offeringBody.isBundle) {
                        // Bundle offerings cannot contain a productSpecification
                        if (offeringBody.productSpecification) {
                            return callback({
                                status: 422,
                                message: 'Product offering bundles cannot contain a product specification'
                            });
                        }

                        // Validate that at least two offerings have been included
                        if (!offeringBody.bundledProductOffering || offeringBody.bundledProductOffering.length < 2) {
                            return callback({
                                status: 422,
                                message: 'Product offering bundles must contain at least two bundled offerings'
                            });
                        }

                        // Validate that the bundled offerings exists
                        async.each(
                            offeringBody.bundledProductOffering,
                            function(offering, taskCallback) {
                                try{
                                    if (!offering.href) {
                                        return taskCallback({
                                            status: 422,
                                            message: 'Missing required field href in bundled offering'
                                        });
                                    }

                                    const offeringPath = `/productOffering/${offering.id}`
                                    retrieveAsset(offeringPath, function(err, result) {
                                        if (err) {
                                            var id = offering.id ? offering.id : '';
                                            return taskCallback({
                                                status: 422,
                                                message:
                                                    'The bundled offering ' + id + ' cannot be accessed or does not exists'
                                            });
                                        }

                                        // Check that the included offering is not also a bundle
                                        var bundledOffering = result.body;
                                        if (bundledOffering.isBundle) {
                                            return taskCallback({
                                                status: 422,
                                                message: 'Product offering bundles cannot include another bundle'
                                            });
                                        }

                                        var userNotAllowedMsg = 'You are not allowed to bundle offerings you do not own';
                                        validateAssetPermissions(
                                            req,
                                            bundledOffering,
                                            validStates,
                                            errorMessageStateProduct,
                                            userNotAllowedMsg,
                                            taskCallback
                                        );
                                    });

                                } catch(err){
                                    return taskCallback({
                                        status: 500,
                                        message: 'An unexpected error occurred, contact the support team.'
                                    })
                                }
                            },
                            lifecycleHandler
                        );
                    } else {
                        // Non bundles cannot contain a bundleProductOffering
                        if (offeringBody.bundledProductOffering && offeringBody.bundledProductOffering.length > 0) {
                            return callback({
                                status: 422,
                                message:
                                    'Product offerings which are not a bundle cannot contain a bundled product offering'
                            });
                        }

                        // Check that a productSpecification has been included
                        if (
                            !offeringBody.productSpecification ||
                            utils.emptyObject(offeringBody.productSpecification)
                        ) {
                            return callback({
                                status: 422,
                                message: 'Product offerings must contain a productSpecification'
                            });
                        }

                        /*if (!offeringBody.productSpecification.href) {
                            return callback({
                                status: 422,
                                message: 'Missing required field href in product specification'
                            });
                        }*/

                        // Check that the product attached to the offering is owned by the same user
                        retrieveProduct(offeringBody.productSpecification.id, function(err, result) {
                            if (err) {
                                callback(err);
                            } else {
                                var operation = previousBody != null ? 'update' : 'create';
                                var userNotAllowedMsg =
                                    'You are not allowed to ' + operation + ' offerings for products you do not own';
                                var product = result.body;

                                validateAssetPermissions(
                                    req,
                                    product,
                                    validStates,
                                    errorMessageStateProduct,
                                    userNotAllowedMsg,
                                    lifecycleHandler
                                );
                            }
                        });
                    }
                }
            }
        );
    };

    const checkExistingCategoryById = function(categoryId, callback) {
        const categoryPath = '/category';
        retrieveAsset(`${categoryPath}/${categoryId}`, function(err, result) {
            if (err) {
                if (err.status == 404) {
                    callback({
                        status: 400,
                        message: 'Invalid category with id: ' + categoryId
                    });
                } else {
                    callback({
                        status: 500,
                        message: 'It was impossible to check if the category with id: ' + categoryId + ' already exists'
                    });
                }
            } else {
                callback(null);
            }
        });
    };

    const checkExistingCategory = function(categoryName, isRoot, parentId, callback) {
        const categoryPath = '/category';
        let queryParams = '?lifecycleStatus=Launched&name=' + categoryName;

        if (isRoot) {
            queryParams += '&isRoot=true';
        } else {
            queryParams += '&parentId=' + parentId;
        }

        retrieveAsset(categoryPath + queryParams, function(err, result) {
            if (err) {
                callback({
                    status: 500,
                    message: 'It was impossible to check if the provided category already exists'
                });
            } else {
                const existingCategories = result.body;

                if (!existingCategories.length) {
                    callback(null);
                } else {
                    callback({
                        status: 409,
                        message: 'This category already exists'
                    });
                }
            }
        });
    };

    const validateCategory = function(req, updatedCategory, oldCategory, action, callback) {
        // Categories can only be created by administrators
        if (!utils.hasRole(req.user, config.roles.admin)) {
            callback({
                status: 403,
                message: 'Only administrators can ' + action + ' categories'
            });
        } else {
            if (updatedCategory && ['POST', 'PATCH', 'PUT'].indexOf(req.method.toUpperCase()) >= 0) {
                // Categories are created as root when isRoot is not included
                const isRoot =
                    'isRoot' in updatedCategory ? updatedCategory.isRoot : oldCategory ? oldCategory.isRoot : true;
                const parentId =
                    'parentId' in updatedCategory
                        ? updatedCategory.parentId
                        : oldCategory
                            ? oldCategory.parentId
                            : null;

                if (isRoot && parentId) {
                    callback({
                        status: 400,
                        message: 'Parent ID cannot be included when the category is root'
                    });
                } else if (!isRoot && !parentId) {
                    callback({
                        status: 400,
                        message: 'Non-root categories must contain a parent category'
                    });
                } else {
                    const categoryName =
                        'name' in updatedCategory ? updatedCategory.name : oldCategory ? oldCategory.name : null;

                    if (!categoryName) {
                        callback({
                            status: 400,
                            message: 'Category name is mandatory'
                        });
                    } else {
                        const fieldUpdated = (oldCategory, updatedCategory, field) => {
                            return (
                                oldCategory && updatedCategory[field] && updatedCategory[field] != oldCategory[field]
                            );
                        };

                        const newCategory = updatedCategory && !oldCategory;
                        const nameUpdated = fieldUpdated(oldCategory, updatedCategory, 'name');
                        const isRootUpdated = fieldUpdated(oldCategory, updatedCategory, 'isRoot');
                        const parentIdUpdated = fieldUpdated(oldCategory, updatedCategory, 'parentId');

                        // We should check for other categories with the same properties (name, isRoot, parentId) when:
                        //   1.- The category is new (updatedCategory is not null && oldCategory is null)
                        //   2.- The name of the category is updated
                        //   3.- The parent ID of the category is updated
                        //   4.- The root status of the category is changed
                        if (newCategory || nameUpdated || isRootUpdated || parentIdUpdated) {
                            async.series(
                                [
                                    function(callback) {
                                        if (!isRoot) {
                                            // Check parent category
                                            checkExistingCategoryById(parentId, callback);
                                        } else {
                                            callback(null);
                                        }
                                    },
                                    function(callback) {
                                        checkExistingCategory(categoryName, isRoot, parentId, callback);
                                    }
                                ],
                                callback
                            );
                        } else {
                            callback(null);
                        }
                    }
                }
            } else {
                callback(null);
            }
        }
    };

    const checkDependencySpecs = function(prevBody, newBody, callback){
        if (!!prevBody.lifecycleStatus && prevBody.lifecycleStatus.toLowerCase() !== 'launched' &&
            !!newBody.lifecycleStatus && newBody.lifecycleStatus.toLowerCase() === 'launched'
        ){
            async.series([
                function(callback){
                    servSpecCheck = (newBody.serviceSpecification)? newBody.serviceSpecification : prevBody.serviceSpecification
                    if (!!servSpecCheck && servSpecCheck.length > 0){
                        getDependencySpecs(config.endpoints.service , 'serviceSpecification', servSpecCheck, 'lifecycleStatus',
                            function (err, response){
                                if (err){
                                    return callback({
                                        status: 400,
                                        message: 'Error getting service specification through the API'
                                    })
                                }
                                else {
                                    const serviceSpecification = response.body
                                    if(!tmfUtils.haveSameStatus('launched', serviceSpecification)){
                                        return callback({
                                            status: 409,
                                            message: 'It is not allowed to launch a product spec without launching service spec previously'
                                        })
                                    }
                                    callback(null)
                                }
                            }
                        )
                    }
                    else {
                        callback(null)
                    }
                },
                function(callback){
                    resSpecCheck = (newBody.resourceSpecification)? newBody.resourceSpecification : prevBody.resourceSpecification
                    if(!!resSpecCheck && resSpecCheck.length >0){
                        getDependencySpecs(config.endpoints.resource, 'resourceSpecification', resSpecCheck, 'lifecycleStatus',
                            function (err, response){
                                if (err){
                                    return callback({
                                        status: 400,
                                        message: 'Error getting resource specification through the API'
                                    })
                                }
                                else {
                                    const resourceSpecification = response.body
                                    if(!tmfUtils.haveSameStatus('launched', resourceSpecification)){
                                        return callback({
                                            status: 409,
                                            message: 'It is not allowed to launch a product spec without launching resource spec previously'
                                        })
                                    }
                                    callback(null)
                                }
                            }
                        )
                    }
                    else {
                        callback(null)
                    }
                }
            ], callback)
        }
        else{
            callback(null)
        }
    }

    const validateProductUpdate = function(req, prevBody, newBody, callback) {
        const newCharacteristics = Array.isArray(newBody.productSpecCharacteristic)
            ? newBody.productSpecCharacteristic
            : null;
        const previousCharacteristics = Array.isArray(prevBody.productSpecCharacteristic)
            ? prevBody.productSpecCharacteristic
            : [];
        const newCharacteristicIds = new Set(
            (newCharacteristics || []).filter((characteristic) => characteristic && characteristic.id)
                .map((characteristic) => characteristic.id)
        );
        const removedCharacteristicIds = newCharacteristics
            ? previousCharacteristics
                .filter((characteristic) =>
                    characteristic && characteristic.id && !newCharacteristicIds.has(characteristic.id)
                )
                .map((characteristic) => characteristic.id)
            : [];

        if (removedCharacteristicIds.length > 0) {
            if (String(prevBody.lifecycleStatus || '').toLowerCase() !== ACTIVE_STATE) {
                return callback({
                    status: 422,
                    message: 'Product specification characteristics can only be removed from active product specifications'
                });
            }

            if (!req.extraData) {
                req.extraData = {};
            }
            req.extraData.productSpecificationId = prevBody.id;
            req.extraData.removedProductSpecCharacteristicIds = removedCharacteristicIds;
        }

        if (
            (!!newBody.isBundle || !!newBody.bundledProductSpecification) &&
            prevBody.lifecycleStatus.toLowerCase() != 'active'
        ) {
            return callback({
                status: 422,
                message:
                    'It is not allowed to update bundle related attributes (isBundle, bundledProductSpecification) in launched products'
            });
        }
        checkDependencySpecs(prevBody, newBody, callback);
    };

    const validateProduct = function(req, productSpec, previousProductSpec, callback) {

        if(productSpec && productSpec.name!==null && productSpec.name!==undefined){ // productSpec.name === '' should enter here
            const errorMessage = tmfUtils.validateNameField(productSpec.name, 'Product spec');
            if (errorMessage) {
                return callback({
                    status: 422,
                    message: errorMessage
                });
            }
        } else if(productSpec && req.method === 'POST'){ // productSpec.name is null or undefined and it is a POST request
            return callback({
                status: 422,
                message: 'Product spec name is mandatory'
            });
        }
        if (productSpec && productSpec.description) {
            const errorMessage = tmfUtils.validateDescriptionField(productSpec.description, 'Product spec');
            if (errorMessage) {
                return callback({
                    status: 422,
                    message: errorMessage
                });
            }
        }

        const hasInvalidProductImage = productSpec &&
            Array.isArray(productSpec.attachment) &&
            productSpec.attachment.some((attachment) =>
                isProductProfilePicture(attachment) && !hasAllowedProductImageType(attachment)
            );
        if (hasInvalidProductImage) {
            return callback({
                status: 422,
                message: 'Product profile picture must use a valid image format (SVG, PNG, JPEG or GIF)'
            });
        }

        const previousCharacteristics = previousProductSpec && Array.isArray(previousProductSpec.productSpecCharacteristic)
            ? previousProductSpec.productSpecCharacteristic
            : null;
        if (
            productSpec &&
            productSpec.productSpecCharacteristic &&
            !tmfUtils.validateCharacteristics(productSpec.productSpecCharacteristic, previousCharacteristics)
        ){
            return callback({
                    status: 422,
                    message: "Invalid product spec characteristics"
                });
        }

        // Check if the product is a bundle
        if (!productSpec.isBundle) {
            return callback(null);
        }

        // Check that al least two products have been included
        if (!productSpec.bundledProductSpecification || productSpec.bundledProductSpecification.length < 2) {
            return callback({
                status: 422,
                message: 'Product spec bundles must contain at least two bundled product specs'
            });
        }

        async.each(
            productSpec.bundledProductSpecification,
            function(spec, taskCallback) {
                try{
                    // Validate that the bundled products exists
                    if (!spec.href) {
                        return taskCallback({
                            status: 422,
                            message: 'Missing required field href in bundleProductSpecification'
                        });
                    }
    
                    retrieveProduct(spec.id, function(err, result) {
                        if (err) {
                            taskCallback(err);
                        } else {
                            const product = result.body;
    
                            // Validate that the bundle products belong to the same owner
                            if (!tmfUtils.isOwner(req, product)) {
                                return taskCallback({
                                    status: 403,
                                    message:
                                        'You are not authorized to include the product spec ' +
                                        product.id +
                                        ' in a product spec bundle'
                                });
                            }

                            // Validate that the bundle products are not also bundles
                            if (product.isBundle) {
                                return taskCallback({
                                    status: 422,
                                    message:
                                        'It is not possible to include a product spec bundle in another product spec bundle'
                                });
                            }

                            // Validate that the bundled products are in a valid life cycle state (Active or launched)
                            if (product.lifecycleStatus && [ACTIVE_STATE, LAUNCHED_STATE].indexOf(product.lifecycleStatus.toLowerCase()) < 0) {
                                return taskCallback({
                                    status: 422,
                                    message: 'Only Active or Launched product specs can be included in a bundle'
                                });
                            }

                            taskCallback(null);
                        }
                    });

                }
                catch(err){
                    return taskCallback({
                        status: 500,
                        message: 'An unexpected error occurred, contact the support team.'
                    })
                }
            },
            function(err) {
                callback(err);
            }
        );
    };

    const checkExistingCatalog = function(catalogName, callback) {
        const catalogPath = '/catalog';
        const invalidChars = /[<>%"|]/;
        const trimmedName = catalogName.trim();
        // TM Forum rejects a lone apostrophe and Scorpio ignores surrounding apostrophes.
        if (invalidChars.test(catalogName) || (trimmedName.startsWith("'") && trimmedName.endsWith("'"))) {
            return callback({
                status: 400,
                message: 'Invalid format, these characters have been temporarily disabled'
            });
        }
        const queryParams = '?name=' + encodeURIComponent(catalogName);
        retrieveAsset(catalogPath + queryParams, function(err, result) {
            if (err) {
                    callback({
                        status: 500,
                        message: 'It was impossible to check if there is another catalog with the same name'
                    });
            } else {
                const existingCatalog = result.body;

                if (!existingCatalog.length) {
                    callback();
                } else {
                    callback({
                        status: 409,
                        message: 'This catalog name is already taken'
                    });
                }
            }
        });
    };

    const createCatalogCategories = async function(req, catalogBody, callback) {
        logger.info('Attaching a category to the new catalog');
        const categoryBody = {
            isRoot: true,
            name: catalogBody.name,
            lifecycleStatus: 'Launched'
        }

        try {
            await tmfUtils.attachRelatedPartyObj('catalogCategory', categoryBody, req.user)
        } catch (err) {
            logger.error('Error attaching related parties to the associated category');
            return callback({
                status: 500,
                message: 'Error creating the associated category'
            })
        }

        createAsset('/category', categoryBody, function(err, result) {
            if (err){
                console.log(err)
                logger.error('Error creating the associated category');
                callback({
                    status: 500,
                    message: 'Error creating the associated category'
                })
            } else {
                logger.info('Updating the created catalog');
                const category = result.body
                catalogBody.category = [{
                    id: category.id,
                    href: category.href,
                    name: category.name
                }]
                utils.updateBody(req, catalogBody);
                callback(null)
            }
        })
    }

    const validateCatalog = function(req, prevCatalog, catalog, callback) {
        if(catalog && catalog.name !== null && catalog.name !== undefined){ // catalog.name === '' should enter here
            const errorMessage = tmfUtils.validateNameField(catalog.name, 'Catalog');
            if (errorMessage) {
                logger.error('Invalid catalog name');
                return callback({
                    status: 422,
                    message: errorMessage
                });
            }
        }
        else if(catalog && !prevCatalog){
            return callback({
                status: 422,
                message: 'Catalog name is mandatory'
            });
        }
        // Check that the catalog description
        if (catalog && catalog.description) {
            const errorMessage = tmfUtils.validateDescriptionField(catalog.description, 'Catalog');
            if (errorMessage) {
                return callback({
                    status: 422,
                    message: errorMessage
                });
            }
        }
        // Check that the catalog name is not already taken
        if (catalog && (!prevCatalog || catalog.name)) {
            checkExistingCatalog(catalog.name, callback);
        } else {
            callback(null);
        }
    };

    //////////////////////////////////////////////////////////////////////////////////////////////
    ////////////////////////////////////////// CREATION //////////////////////////////////////////
    //////////////////////////////////////////////////////////////////////////////////////////////

    const createHandler = function(req, resp, callback) {
        if (tmfUtils.isOwner(req, resp)) {
            callback(null);
        } else {
            callback({
                status: 403,
                message: 'The user making the request and the specified owner are not the same user'
            });
        }
    };

    // Validate the creation of a resource
    const validateCreation = function(req, callback) {
        let body;
        // The request body may not be well formed
        try {
            body = JSON.parse(req.body);
        } catch (e) {
            callback({
                status: 400,
                message: 'The provided body is not a valid JSON'
            });

            return; // EXIT
        }

        // Catalog stuff should include a validFor field
        if (!body.validFor) {
            body.validFor = {
                startDateTime: new Date().toISOString()
            };
            utils.updateBody(req, body);
        }

        if (categoriesPattern.test(req.apiUrl)) {
            validateCategory(req, body, null, 'create', callback);
        } else {
            // Check that the user has the seller role or is an admin
            if (!utils.hasRole(req.user, config.roles.seller)) {
                callback({
                    status: 403,
                    message: 'You are not authorized to create resources'
                });

                return; // EXIT
            }

            if (offeringsPattern.test(req.apiUrl)) {
                logger.info('Validating offering creation');
                validateOffering(req, req.apiUrl, null, body, function(err) {
                    if (err) {
                        callback(err);
                    } else {
                        const storeCall = () => {
                            storeClient.validateOffering(body, req.user, function(err) {
                                if (err) {
                                    callback(err);
                                } else {
                                    // The current implementation of the APIs does not support the
                                    // catalog ID in offering URL
                                    req.apiUrl = '/catalog/productOffering'
                                    callback(null);
                                }
                            });
                        }

                        if (catalogOfferingsPattern.test(req.apiUrl)) {
                            logger.info('Validating offering creation using a catalog ID URL');
                            attachCatalogCategory(req, req.apiUrl, body, (err) => {
                                if (err) {
                                    return callback(err);
                                }
                                storeCall();
                            })
                        } else {
                            storeCall();
                        }
                    }
                });
            } else if (productsPattern.test(req.apiUrl)) {
                createHandler(req, body, function(err) {
                    if (err) {
                        return callback(err);
                    }

                    validateProduct(req, body, null, function(err) {
                        if (err) {
                            callback(err);
                        } else {
                            // Check that the product specification contains a valid product
                            // according to the charging backend
                            storeClient.validateProduct(body, req.user, callback);
                        }
                    });
                });
            } else if (catalogsPattern.test(req.apiUrl)) {
                validateCatalog(req, null, body, function(result) {
                    if (result) {
                        callback(result);
                    } else {
                        createHandler(req, body, (err) => {
                            if (err) {
                                return callback(err);
                            }
                            createCatalogCategories(req, body, callback)
                        });
                    }
                });
            }
            else if(pricePattern.test(req.apiUrl)){
                validateOfferingPrice(req, null, callback);
            }
            else {
                callback(null);
                //createHandler(req, body, callback);
            }
        }
    };

    const getEffectiveField = function(body, previousBody, field) {
        return body[field] !== undefined ? body[field] : previousBody && previousBody[field];
    }

    const getUniqueConstraintRef = function(pricePlan, previousBody) {
        const relationships = getEffectiveField(pricePlan, previousBody, 'popRelationship');
        const constraintRefs = (Array.isArray(relationships) ? relationships : []).filter((relationship) =>
            relationship && String(relationship.relationshipType || '').toLowerCase() === CONSTRAINT_PRICE_TYPE
        );

        if (constraintRefs.length > 1) {
            return {
                error: {
                    status: 422,
                    message: 'The price plan can only reference one constraint price'
                }
            };
        }

        if (constraintRefs.length === 1 && !constraintRefs[0].id) {
            return {
                error: {
                    status: 422,
                    message: 'The price plan contains a constraint reference without an id'
                }
            };
        }

        return { result: constraintRefs[0] || null };
    }

    const retrievePricesTMF = async function(ids, errorMessage) {
        const pricesMap = new Map();
        const uniqueIds = Array.from(new Set(ids));

        for (let i = 0; i < uniqueIds.length; i += PRICE_COMPONENT_QUERY_BATCH_SIZE) {
            const batch = uniqueIds.slice(i, i + PRICE_COMPONENT_QUERY_BATCH_SIZE);
            let response;
            try {
                response = await retrieveAssetAsync(
                    `/productOfferingPrice?id=${batch.join(',')}&limit=${batch.length}`
                );
            } catch (err) {
                return {
                    error: {
                        status: 422,
                        message: errorMessage
                    }
                };
            }

            const prices = Array.isArray(response.body) ? response.body : [];
            for (const price of prices) {
                pricesMap.set(price.id, price);
            }
        }

        return { result: pricesMap };
    }

    const getCharValueUses = function(price) {
        return Array.isArray(price && price.prodSpecCharValueUse)
            ? price.prodSpecCharValueUse
            : [];
    }

    const removeDeletedCharacteristicsFromPrices = async function(productSpecificationId, removedCharacteristicIds) {
        const cleanupError = {
            status: 500,
            message: 'The references to the removed product specification characteristics could not be updated'
        };
        const pricePlanIds = [];
        let offset = 0;
        let offerings;

        do {
            let response;
            try {
                response = await retrieveAssetAsync(
                    `/productOffering?productSpecification.id=${encodeURIComponent(productSpecificationId)}` +
                    `&limit=${PRICE_PLAN_QUERY_PAGE_SIZE}&offset=${offset}`
                );
            } catch (err) {
                throw cleanupError;
            }

            offerings = Array.isArray(response.body) ? response.body : [];
            for (const offering of offerings) {
                const pricePlans = Array.isArray(offering.productOfferingPrice)
                    ? offering.productOfferingPrice
                    : offering.productOfferingPrice ? [offering.productOfferingPrice] : [];
                for (const pricePlan of pricePlans) {
                    if (pricePlan && pricePlan.id) {
                        pricePlanIds.push(pricePlan.id);
                    }
                }
            }
            offset += offerings.length;
        } while (offerings.length === PRICE_PLAN_QUERY_PAGE_SIZE);

        const pricePlanMap = await retrievePricesTMF(pricePlanIds, cleanupError.message);
        if (pricePlanMap.error) {
            throw cleanupError;
        }

        const relatedPriceIds = [];
        for (const pricePlan of pricePlanMap.result.values()) {
            const priceComponents = Array.isArray(pricePlan.bundledPopRelationship)
                ? pricePlan.bundledPopRelationship
                : pricePlan.bundledPopRelationship ? [pricePlan.bundledPopRelationship] : [];
            for (const priceComponent of priceComponents) {
                if (priceComponent && priceComponent.id) {
                    relatedPriceIds.push(priceComponent.id);
                }
            }

            const relationships = Array.isArray(pricePlan.popRelationship)
                ? pricePlan.popRelationship
                : pricePlan.popRelationship ? [pricePlan.popRelationship] : [];
            for (const relationship of relationships) {
                if (
                    relationship && relationship.id &&
                    String(relationship.relationshipType || '').toLowerCase() === CONSTRAINT_PRICE_TYPE
                ) {
                    relatedPriceIds.push(relationship.id);
                }
            }
        }

        const relatedPriceMap = await retrievePricesTMF(relatedPriceIds, cleanupError.message);
        if (relatedPriceMap.error) {
            throw cleanupError;
        }

        const removedIds = new Set(removedCharacteristicIds);
        for (const price of relatedPriceMap.result.values()) {
            const currentValueUses = getCharValueUses(price);
            const updatedValueUses = currentValueUses.filter((valueUse) =>
                !valueUse || !removedIds.has(valueUse.id)
            );
            if (updatedValueUses.length === currentValueUses.length) {
                continue;
            }

            await new Promise((resolve, reject) => {
                updateAsset(`/productOfferingPrice/${encodeURIComponent(price.id)}`, {
                    prodSpecCharValueUse: updatedValueUses
                }, function(err) {
                    if (err) {
                        reject(cleanupError);
                    } else {
                        resolve();
                    }
                });
            });
        }
    }

    const isPriceAllowedByConstraint = function(price, constraintValueUses) {
        for (const priceValueUse of getCharValueUses(price)) {
            if (!priceValueUse || !priceValueUse.name) {
                continue;
            }
            const matchingConstraintValueUses = constraintValueUses.filter((valueUse) =>
                valueUse && valueUse.name === priceValueUse.name
            );

            for (const constraintValueUse of matchingConstraintValueUses) {
                const constraintValues = Array.isArray(constraintValueUse.productSpecCharacteristicValue)
                    ? constraintValueUse.productSpecCharacteristicValue
                    : [];
                if (constraintValues.length === 0) {
                    return false;
                }

                const priceValues = Array.isArray(priceValueUse.productSpecCharacteristicValue)
                    ? priceValueUse.productSpecCharacteristicValue
                    : [];
                if (priceValues.length === 0) {
                    return false;
                }

                for (const priceValue of priceValues) {
                    const valueIsForbidden = constraintValues.some((constraintValue) => {
                        const priceIsRange = priceValue && priceValue.valueFrom !== undefined &&
                            priceValue.valueTo !== undefined;
                        const constraintIsRange = constraintValue && constraintValue.valueFrom !== undefined &&
                            constraintValue.valueTo !== undefined;

                        if (priceIsRange && constraintIsRange) {
                            const priceFrom = Number(priceValue.valueFrom);
                            const priceTo = Number(priceValue.valueTo);
                            const constraintFrom = Number(constraintValue.valueFrom);
                            const constraintTo = Number(constraintValue.valueTo);
                            return Number.isFinite(priceFrom) && Number.isFinite(priceTo) &&
                                Number.isFinite(constraintFrom) && Number.isFinite(constraintTo) &&
                                priceFrom <= priceTo && constraintFrom <= constraintTo &&
                                priceFrom <= constraintTo && priceTo >= constraintFrom;
                        }

                        return priceValue && constraintValue && priceValue.value !== undefined &&
                            constraintValue.value !== undefined && equal(priceValue.value, constraintValue.value);
                    });

                    if (valueIsForbidden) {
                        return false;
                    }
                }
            }
        }

        return true;
    }

    const getPPConstraintValueUses = async function(pricePlan, previousBody) {
        const constraintRef = getUniqueConstraintRef(pricePlan, previousBody);
        if (constraintRef.error) {
            return constraintRef;
        }
        if (!constraintRef.result) {
            return { constraintValueUses: [] };
        }

        const constraintPriceId = constraintRef.result.id;

        const constraintMap = await retrievePricesTMF(
            [constraintPriceId],
            'The constraint referenced by the price plan cannot be retrieved'
        );
        if (constraintMap.error) {
            return constraintMap;
        }

        const constraintPrice = constraintMap.result.get(constraintPriceId);
        if (!constraintPrice) {
            return {
                error: {
                    status: 422,
                    message: `The constraint ${constraintPriceId} referenced by the price plan cannot be accessed or does not exist`
                }
            };
        }

        if (constraintPrice.isBundle !== false ||
            String(constraintPrice.priceType || '').toLowerCase() !== CONSTRAINT_PRICE_TYPE) {
            return {
                error: {
                    status: 422,
                    message: 'The constraint relationship must reference a non-bundled ProductOfferingPrice with priceType constraint'
                }
            };
        }

        return { constraintValueUses: getCharValueUses(constraintPrice) };
    }

    const validatePricePlanComponents = async function(priceComponentRefs, constraintValueUses, { singlePlan = true } = {}) {
        if (!Array.isArray(priceComponentRefs) || priceComponentRefs.length === 0) {
            return null;
        }

        const priceComponentIds = [];
        for (const priceComponentRef of priceComponentRefs) {
            if (!priceComponentRef || !priceComponentRef.id) {
                return {
                    status: 422,
                    message: 'The price plan contains a price component reference without an id'
                };
            }
            priceComponentIds.push(priceComponentRef.id);
        }

        const priceComponentMap = await retrievePricesTMF(
            priceComponentIds,
            'The price components referenced by the price plan cannot be retrieved'
        );
        if (priceComponentMap.error) {
            return priceComponentMap.error;
        }

        for (const priceComponentRef of priceComponentRefs) {
            const priceComponent = priceComponentMap.result.get(priceComponentRef.id);
            if (!priceComponent) {
                return {
                    status: 422,
                    message: `The price component ${priceComponentRef.id} referenced by the price plan cannot be accessed or does not exist`
                };
            }

            if (priceComponent.isBundle !== false) {
                return {
                    status: 422,
                    message: 'The price plan can only contain price components with isBundle set to false'
                };
            }

            if (String(priceComponent.priceType || '').toLowerCase() === CONSTRAINT_PRICE_TYPE) {
                return {
                    status: 422,
                    message: 'A constraint price cannot be included as a price component of a price plan'
                };
            }

            if (singlePlan && priceComponentRefs.length > 1 && tmfUtils.isFree(priceComponent)) {
                return INVALID_FREE_PLAN;
            }

            if (!isPriceAllowedByConstraint(priceComponent, constraintValueUses)) {
                return {
                    status: 422,
                    message: 'The price plan contains a price component that uses a forbidden characteristic'
                };
            }
        }

        return null;
    }

    const validatePricePlan = async function(offerPrice, previousBody) {
        const constraintRef = getUniqueConstraintRef(offerPrice, previousBody);
        if (constraintRef.error) {
            return constraintRef.error;
        }

        const valueUses = getEffectiveField(offerPrice, previousBody, 'prodSpecCharValueUse');
        if (constraintRef.result && Array.isArray(valueUses) && valueUses.length > 0) {
            return {
                status: 422,
                message: 'A price plan with prodSpecCharValueUse cannot reference a constraint'
            };
        }

        if (!previousBody || offerPrice.bundledPopRelationship !== undefined || offerPrice.popRelationship !== undefined) {
            const constraintResult = await getPPConstraintValueUses(offerPrice, previousBody);
            if (constraintResult.error) {
                return constraintResult.error;
            }

            const priceComponentRefs = getEffectiveField(offerPrice, previousBody, 'bundledPopRelationship');
            const validationError = await validatePricePlanComponents(
                priceComponentRefs,
                constraintResult.constraintValueUses
            );
            if (validationError) {
                return validationError;
            }
        }

        return null;
    }

    const validatePriceComponent = async function(offerPrice, previousBody, isFree) {
        const checkConstraints = getCharValueUses(offerPrice).length > 0;
        if (!isFree && !checkConstraints) {
            return null;
        }

        let offset = 0;
        let pricePlans;
        do {
            let result;
            try {
                result = await retrieveAssetAsync(
                    `/productOfferingPrice?bundledPopRelationship.id=${encodeURIComponent(previousBody.id)}` +
                    `&limit=${PRICE_PLAN_QUERY_PAGE_SIZE}&offset=${offset}`
                );
            } catch (err) {
                return {
                    status: 422,
                    message: 'The price plans referencing the price component cannot be retrieved'
                };
            }

            pricePlans = Array.isArray(result.body) ? result.body : [];
            const constraintPriceRefs = [];
            const constraintPriceIds = [];
            for (const pricePlan of pricePlans) {
                if (isFree && pricePlan.bundledPopRelationship?.length > 1) {
                    return INVALID_FREE_PLAN;
                }
                if (!checkConstraints) {
                    continue;
                }

                const constraintRef = getUniqueConstraintRef(pricePlan);
                if (constraintRef.error) {
                    return constraintRef.error;
                }
                if (constraintRef.result) {
                    constraintPriceRefs.push(constraintRef.result);
                    constraintPriceIds.push(constraintRef.result.id);
                }
            }

            const constraintMap = await retrievePricesTMF(
                constraintPriceIds,
                'The constraints referenced by the price plans cannot be retrieved'
            );
            if (constraintMap.error) {
                return constraintMap.error;
            }

            for (const constraintPriceRef of constraintPriceRefs) {
                const constraintPrice = constraintMap.result.get(constraintPriceRef.id);
                if (!constraintPrice || constraintPrice.isBundle !== false || String(constraintPrice.priceType || '').toLowerCase() !== CONSTRAINT_PRICE_TYPE) {
                    return {
                        status: 422,
                        message: 'A price plan references an invalid constraint price'
                    };
                }

                const priceIsAllowed = isPriceAllowedByConstraint(
                    offerPrice,
                    getCharValueUses(constraintPrice)
                );
                if (!priceIsAllowed) {
                    return {
                        status: 422,
                        message: 'The price component uses a characteristic forbidden by one of its price plans'
                    };
                }
            }

            offset += pricePlans.length;
        } while (pricePlans.length === PRICE_PLAN_QUERY_PAGE_SIZE);

        return null;
    }

    const validateConstraintPrice = async function(offerPrice, previousBody) {
        const constraintValueUses = getCharValueUses(offerPrice);
        if (constraintValueUses.some((valueUse) =>
            String(valueUse?.name || '')
                .trim()
                .toLowerCase()
                .startsWith('compliance:')
        )) {
            return {
                status: 422,
                message: 'Compliance characteristics cannot be used in price constraints'
            };
        }

        if (!previousBody) {
            return null;
        }

        if (constraintValueUses.length === 0) {
            return null;
        }

        let offset = 0;
        let referencedPricePlans;
        do {
            let result;
            try {
                result = await retrieveAssetAsync(
                    `/productOfferingPrice?popRelationship.id=${encodeURIComponent(previousBody.id)}` +
                    `&limit=${PRICE_PLAN_QUERY_PAGE_SIZE}&offset=${offset}`
                );
            } catch (err) {
                return {
                    status: 422,
                    message: 'The price plans referencing the constraint cannot be retrieved'
                };
            }

            referencedPricePlans = Array.isArray(result.body) ? result.body : [];
            const priceComponentRefs = [];
            for (const pricePlan of referencedPricePlans) {
                if (pricePlan.isBundle !== true) {
                    continue;
                }
                const constraintRef = getUniqueConstraintRef(pricePlan);
                if (constraintRef.error) {
                    return constraintRef.error;
                }
                if (!constraintRef.result || constraintRef.result.id !== previousBody.id) {
                    continue;
                }

                const planComponentRefs = Array.isArray(pricePlan.bundledPopRelationship)
                    ? pricePlan.bundledPopRelationship
                    : [];
                priceComponentRefs.push(...planComponentRefs);
            }

            const validationError = await validatePricePlanComponents(
                priceComponentRefs,
                constraintValueUses,
                { singlePlan: false }
            );
            if (validationError) {
                return validationError;
            }

            offset += referencedPricePlans.length;
        } while (referencedPricePlans.length === PRICE_PLAN_QUERY_PAGE_SIZE);

        return null;
    }

    const validateOfferingPrice = async function (req, previousBody, callback){
        const offerPrice = JSON.parse(req.body)
        // check if it is a valid percentage
        if (offerPrice && offerPrice.priceType && offerPrice.priceType.toLowerCase() === 'discount' && !tmfUtils.isValidDiscount(offerPrice)) {
            return callback({
                status: 422,
                message: 'Discount must be either a number or a string representing a number, percentage must be between 0 and 100 and fixed amount must be higher than 0'
            })
        }

        if (offerPrice && offerPrice.unitOfMeasure && !tmfUtils.isValidAmount(offerPrice.unitOfMeasure.amount)) {
            return callback({
                status: 422,
                message: 'Amount must be either a number or a string representing a number greater than 0'
            })
        }

        // A type-only PATCH must also validate the stored price.
        const price = offerPrice.priceType !== undefined
            ? getEffectiveField(offerPrice, previousBody, 'price')
            : offerPrice.price;
        const isFree = price && tmfUtils.isFree({ ...previousBody, ...offerPrice });
        if (price && !(tmfUtils.isValidPrice(price.value, price.unit) || isFree)) {
            return callback({
                status: 422,
                message: 'Price must be either a number or a string representing a number between 0 and 1.000.000.000 and it must follow the ISO 4217 standard'
            })
        }

        if (previousBody && offerPrice.isBundle !== undefined && offerPrice.isBundle !== previousBody.isBundle) {
            return callback({
                status: 403,
                message: 'Field isBundle cannot be modified'
            });
        }

        if (previousBody && !previousBody.isBundle) { // price component or constraint PATCH
            offerPrice["@schemaLocation"] = config.priceCompSchema
            utils.updateBody(req, offerPrice)
        }

        let validationError = null;
        const isPricePlan = previousBody ? previousBody.isBundle : offerPrice.isBundle;
        const effectivePriceTypeValue = offerPrice.priceType !== undefined ? offerPrice.priceType : previousBody ? previousBody.priceType : '';
        if (isPricePlan) {
            validationError = await validatePricePlan(offerPrice, previousBody);
        } else if (String(effectivePriceTypeValue || '').toLowerCase() === CONSTRAINT_PRICE_TYPE) {
            validationError = await validateConstraintPrice(offerPrice, previousBody);
        } else if (previousBody && (isFree || offerPrice.prodSpecCharValueUse !== undefined)) { // since price discount doesn't have "prodSpecCharValueUse" it will not enter in this condition
            validationError = await validatePriceComponent(offerPrice, previousBody, isFree);
        }

        if (validationError) {
            return callback(validationError);
        }
        callback(null)
    }

    //////////////////////////////////////////////////////////////////////////////////////////////
    /////////////////////////////////////////// UPDATE ///////////////////////////////////////////
    //////////////////////////////////////////////////////////////////////////////////////////////

    const getValidatedStates = function(assetType) {
        // For each state to be validated, this map contains the list of valid states of the offerings
        // attached to the asset whose state is going to be changed and the message to be returned
        // in case the asset cannot be updated
        let validatedStates = {};

        validatedStates[RETIRED_STATE] = {
            offeringsValidStates: [RETIRED_STATE, OBSOLETE_STATE],
            errorMsg: 'All the attached offerings must be retired or obsolete to retire a ' + assetType
        };

        validatedStates[OBSOLETE_STATE] = {
            offeringsValidStates: [OBSOLETE_STATE],
            errorMsg: 'All the attached offerings must be obsolete to make a ' + assetType + ' obsolete'
        };

        return validatedStates;
    };

    const getNewLifeCycle = function(assetBody) {
        return assetBody && LIFE_CYCLE in assetBody ? assetBody[LIFE_CYCLE].toLowerCase() : null;
    };

    const checkOfferingsState = function(offerings, newLifeCycle, validatedStates) {
        const validStates = validatedStates[newLifeCycle]['offeringsValidStates'];
        const offeringsValid = (Array.isArray(offerings) ? offerings : []).every((offering) =>
            validStates.indexOf(String(offering[LIFE_CYCLE] || '').toLowerCase()) >= 0
        );

        return offeringsValid ? null : {
            status: 400,
            message: validatedStates[newLifeCycle]['errorMsg']
        };
    };

    const validateElemOfferings = function(newUrl, newLifeCycle, validatedStates, callback) {
        retrieveAsset(newUrl, function(err, result) {
            if (err) {
                callback({
                    status: 500,
                    message: 'Attached offerings cannot be retrieved'
                });
            } else {
                callback(checkOfferingsState(result.body, newLifeCycle, validatedStates));
            }
        });
    }

    // Retrieves all the offerings attached to a catalog. Offerings are linked to a catalog
    // through the catalog categories. Each category is queried on its own and paginated,
    // since upstream OR queries can return incomplete pages.
    const getCatalogOfferings = async function(catalog) {
        const offerings = new Map();

        for (const categoryId of getCategoryIds(catalog)) {
            let offset = 0;
            let page;

            do {
                const response = await retrieveAssetAsync(
                    `/productOffering?category=${categoryId}&fields=${LIFE_CYCLE}` +
                    `&offset=${offset}&limit=${CATALOG_OFFERINGS_PAGE_SIZE}`
                );
                page = Array.isArray(response.body) ? response.body : [];
                page.forEach((offering) => offerings.set(offering.id, offering));
                offset += CATALOG_OFFERINGS_PAGE_SIZE;
            } while (page.length === CATALOG_OFFERINGS_PAGE_SIZE);
        }

        return Array.from(offerings.values());
    };

    const validateCatalogOfferingsState = function(catalog, newBody, callback) {
        const validatedStates = getValidatedStates('catalog');
        const newLifeCycle = getNewLifeCycle(newBody);

        if (!(newLifeCycle in validatedStates)) {
            return callback(null);
        }

        getCatalogOfferings(catalog)
            .then((offerings) => callback(checkOfferingsState(offerings, newLifeCycle, validatedStates)))
            .catch(() => callback({
                status: 500,
                message: 'Attached offerings cannot be retrieved'
            }));
    };

    const validateProductOfferingsState = function(productBody, offeringsPath, callback) {
        const validatedStates = getValidatedStates('product');
        const newLifeCycle = getNewLifeCycle(productBody);

        if (newLifeCycle in validatedStates) {
            validateElemOfferings(offeringsPath.replace('/catalog/', ''), newLifeCycle, validatedStates, callback);
        } else {
            callback(null);
        }
    };

    const validateBackendUpdate = function(req, previousBody, parsedBody, storeMethod, callback) {
        // Preserve omitted fields and collections; PATCH replaces supplied collections.
        const proposed = Object.assign({}, previousBody, parsedBody, { id: previousBody.id });
        storeMethod(proposed, req.user, (err, response) => {
            if (err) return callback(err);
            if (response.status !== 200) {
                return callback({ status: 502, message: 'The charging backend did not complete update validation' });
            }
            callback(null);
        });
    };

    // Validate the modification of a resource
    const validateUpdate = function(req, callback) {
        const catalogsPattern = new RegExp('/catalog/[^/]+/?$');
        //const offeringsPattern = new RegExp('/catalog/[^/]+/productOffering/[^/]+/?$');
        const offeringsPattern = new RegExp('/productOffering/[^/]+/?$');
        const productsPattern = new RegExp('/productSpecification/[^/]+/?$');
        const pricePattern = new RegExp('/productOfferingPrice/[^/]+/?$');

        try {
            const parsedBody = utils.emptyObject(req.body) ? null : JSON.parse(req.body);

            // Retrieve the resource to be updated or removed
            let url = req.apiUrl.replace(`/${config.endpoints.catalog.path}`, '')
            // THE URL for Offersa include a catalog
            if (offeringsPattern.test(req.apiUrl)) {
                let parts = req.apiUrl.split('/')
                url = `/productOffering/${parts[parts.length - 1]}`
            }

            retrieveAsset(url, function(err, result) {
                if (err) {
                    if (err.status === 404) {
                        callback({
                            status: 404,
                            message: 'The required resource does not exist'
                        });
                    } else {
                        callback({
                            status: 500,
                            message: 'The TMForum APIs fails to retrieve the object you are trying to update/delete'
                        });
                    }
                } else {
                    const previousBody = result.body;
                    // The related party field is sorted, since the order is not important
                    const sortParty = (p1, p2) => {
                        return p1.id > p2.id ? 1 : p2.id > p1.id ? -1 : 0;
                    };
                    if (
                        parsedBody != null &&
                        Object.prototype.hasOwnProperty.call(parsedBody, 'relatedParty') &&
                        (!Array.isArray(parsedBody.relatedParty) ||
                            !equal(previousBody.relatedParty.sort(sortParty), parsedBody.relatedParty.sort(sortParty)))
                    ) {
                        return callback({
                            status: 409,
                            message: 'The field "relatedParty" can not be modified'
                        });
                    }

                    // Catalog stuff should include a validFor field
                    if (parsedBody && !previousBody.validFor && !parsedBody.validFor) {
                        parsedBody.validFor = {
                            startDateTime: new Date().toISOString()
                        };
                        utils.updateBody(req, parsedBody);
                    }

                    if (parsedBody && parsedBody.lifecycleStatus != null && !tmfUtils.isValidStatusTransition(previousBody.lifecycleStatus, parsedBody.lifecycleStatus)) {
                        // The status is being updated
                        return callback({
                            status: 400,
                            message: `Cannot transition from lifecycle status ${previousBody.lifecycleStatus} to ${parsedBody.lifecycleStatus}`
                        })
                    }

                    if (categoryPattern.test(req.apiUrl)) {
                        validateCategory(req, parsedBody, previousBody, 'modify', callback);
                    } else if (offeringsPattern.test(req.apiUrl)) {
                        validateOffering(req, req.apiUrl, previousBody, parsedBody, (err) => {
                            if (err) {
                                callback(err)
                            } else {
                                req.apiUrl = `/catalog${url}`
                                validateBackendUpdate(req, previousBody, parsedBody, storeClient.updateOffering, callback)
                            }
                        });
                    } else if (pricePattern.test(req.apiUrl)) {
                        validateOfferingPrice(req, previousBody, callback);
                    } else {
                        if (tmfUtils.isOwner(req, previousBody)) {
                            if (catalogsPattern.test(req.apiUrl)) {
                                async.series(
                                    [
                                        function(callback) {
                                            // Validate catalog new contents
                                            validateCatalog(req, previousBody, parsedBody, callback);
                                        },
                                        function(callback) {
                                            // Check the state of the offerings contained in the catalog
                                            validateCatalogOfferingsState(previousBody, parsedBody, callback);
                                        }
                                    ],
                                    callback
                                );
                            } else if (productsPattern.test(req.apiUrl)) {
                                async.series(
                                    [
                                        function(callback) {
                                            var url = req.apiUrl;

                                            if (url.endsWith('/')) {
                                                url = url.slice(0, -1);
                                            }

                                            var urlParts = url.split('/');
                                            var productId = urlParts[urlParts.length - 1];

                                            var productSpecificationPos = req.apiUrl.indexOf(
                                                '/productSpecification'
                                            );
                                            var baseUrl = req.apiUrl.substring(0, productSpecificationPos);

                                            var offeringsContainProductPath =
                                                baseUrl + '/productOffering?productSpecification.id=' + productId;

                                            validateProductOfferingsState(
                                                parsedBody,
                                                offeringsContainProductPath,
                                                callback
                                            );
                                        },
                                        function(callback) {
                                            if (parsedBody) {
                                                validateProductUpdate(req, previousBody, parsedBody, callback);
                                            } else {
                                                callback(null);
                                            }
                                        },
                                        function(callback) {
                                            if (parsedBody) {
                                                validateProduct(req, parsedBody, previousBody, callback);
                                            } else {
                                                callback(null);
                                            }
                                        }
                                    ],
                                    (err) => {
                                        if (err) return callback(err);
                                        validateBackendUpdate(req, previousBody, parsedBody, storeClient.updateProduct, callback);
                                    }
                                );
                            } else {
                                callback(null);
                            }

                        } else {
                            callback({
                                status: 403,
                                message: 'The user making the request is not the owner of the accessed resource'
                            });
                        }
                    }
                }
            });
        } catch (e) {
            callback({
                status: 400,
                message: 'The provided body is not a valid JSON'
            });
        }
    };

    //////////////////////////////////////////////////////////////////////////////////////////////
    /////////////////////////////////////////// DELETE ///////////////////////////////////////////
    //////////////////////////////////////////////////////////////////////////////////////////////

    // Catalog elements in Active state behave as drafts, so they can be deleted
    const deleteTargets = [{
        type: 'catalog',
        name: 'catalog',
        pattern: /^\/catalog\/([^/]+)$/,
        path: (id) => `/catalog/${id}`,
        referencedMsg: 'The catalog cannot be deleted because it contains product offerings',
        references: (body) => getCategoryIds(body).map((categoryId) => `/productOffering?category=${categoryId}`)
    }, {
        type: 'product',
        name: 'product spec',
        pattern: /^\/productSpecification\/([^/]+)$/,
        path: (id) => `/productSpecification/${id}`,
        referencedMsg: 'The product spec cannot be deleted because it is used by product offerings or product spec bundles',
        references: (body) => [
            `/productOffering?productSpecification.id=${body.id}`,
            `/productSpecification?bundledProductSpecification.id=${body.id}`
        ]
    }, {
        type: 'offering',
        name: 'product offering',
        // Offerings can be accessed directly or through their catalog
        pattern: /^(?:\/catalog\/[^/]+)?\/productOffering\/([^/]+)$/,
        path: (id) => `/productOffering/${id}`,
        referencedMsg: 'The product offering cannot be deleted because it is included in offering bundles',
        references: (body) => [`/productOffering?bundledProductOffering.id=${body.id}`]
    }];

    const getDeleteTarget = function(apiUrl) {
        const path = apiUrl.split('?')[0]
            .replace(`/${config.endpoints.catalog.path}`, '')
            .replace(/\/$/, '');

        for (const target of deleteTargets) {
            const match = path.match(target.pattern);
            if (match) {
                return { target: target, path: target.path(match[1]) };
            }
        }

        return null;
    };

    const validateDelete = function(req, callback) {
        if (categoryPattern.test(req.apiUrl)) {
            return validateUpdate(req, callback);
        }

        const deleteTarget = getDeleteTarget(req.apiUrl);
        if (deleteTarget == null) {
            return callback({
                status: 405,
                message: 'The HTTP method DELETE is not allowed in the accessed API'
            });
        }

        const target = deleteTarget.target;
        retrieveAsset(deleteTarget.path, function(err, result) {
            if (err) {
                return callback(err.status === 404 ? {
                    status: 404,
                    message: 'The required resource does not exist'
                } : {
                    status: 500,
                    message: 'The TMForum APIs fails to retrieve the object you are trying to update/delete'
                });
            }

            const previousBody = result.body;

            if (!tmfUtils.isOwner(req, previousBody)) {
                return callback({
                    status: 403,
                    message: 'The user making the request is not the owner of the accessed resource'
                });
            }

            if (!tmfUtils.isActive(previousBody)) {
                return callback({
                    status: 409,
                    message: `Only ${target.name}s in Active state can be deleted`
                });
            }

            const endpoint = config.endpoints.catalog;
            const references = target.references(previousBody).map((path) => ({ endpoint: endpoint, path: path }));

            tmfUtils.hasReferences(references).then((referenced) => {
                if (referenced) {
                    return callback({
                        status: 409,
                        message: target.referencedMsg
                    });
                }

                // Offerings accessed through their catalog are removed using the plain TMForum path
                req.apiUrl = `/${config.endpoints.catalog.path}${deleteTarget.path}`;
                req.extraData = Object.assign({}, req.extraData, {
                    deletedAsset: { type: target.type, body: previousBody }
                });
                callback(null);
            }).catch(() => {
                callback({
                    status: 500,
                    message: `It was not possible to check if the ${target.name} is in use`
                });
            });
        });
    };

    const deleteOfferingPrices = async function(offering) {
        const priceIds = (Array.isArray(offering.productOfferingPrice) ? offering.productOfferingPrice : [])
            .map((ref) => ref && ref.id)
            .filter((id) => !!id);

        if (priceIds.length === 0) {
            return;
        }

        // Price plans include their price components as bundled relationships
        const ids = new Set(priceIds);
        const prices = await retrievePricesTMF(priceIds, 'The offering prices cannot be retrieved');

        if (prices.result) {
            prices.result.forEach((price) => {
                (Array.isArray(price.bundledPopRelationship) ? price.bundledPopRelationship : [])
                    .forEach((ref) => ref && ref.id && ids.add(ref.id));
            });
        } else {
            logger.warn(`The price components of the deleted offering ${offering.id} cannot be retrieved`);
        }

        for (const id of ids) {
            try {
                await deleteAssetAsync(`/productOfferingPrice/${id}`);
            } catch (err) {
                logger.warn(`The price ${id} of the deleted offering ${offering.id} cannot be deleted`);
            }
        }
    };

    const deleteCatalogCategories = async function(req, catalog) {
        for (const categoryId of getCategoryIds(catalog)) {
            try {
                const result = await retrieveAssetAsync(`/category/${categoryId}`);

                // Only the root bridge category created with the catalog is owned by the seller,
                // system categories are owned by the operator
                if (result.body && result.body.isRoot && tmfUtils.isOwner(req, result.body)) {
                    await deleteAssetAsync(`/category/${categoryId}`);
                }
            } catch (err) {
                logger.warn(`The category ${categoryId} of the deleted catalog ${catalog.id} cannot be deleted`);
            }
        }
    };

    const cleanUpDeletedAsset = async function(req) {
        const deletedAsset = req.extraData.deletedAsset;
        const body = deletedAsset.body;

        try {
            if (deletedAsset.type === 'offering') {
                await deleteOfferingPrices(body);
            } else if (deletedAsset.type === 'product') {
                // A deleted product spec does not need its compliance credential anymore
                await complianceValidationCache.release(body.id);
            } else if (deletedAsset.type === 'catalog') {
                await deleteCatalogCategories(req, body);
            }
        } catch (err) {
            logger.warn(`The ${deletedAsset.type} ${body.id} was deleted, but its related data cannot be cleaned up: ${err && err.message}`);
        }
    };

    const processQuery = async (req, callback) => {
        const query = req.query || {}

        const rewriteSearchQuery = (resourcePath, result) => {
            const ids = result.hits.map((hit) => {
                return hit.id
            })
            // Use native ID filtering. When there are no matches, use a valid URN that
            // matches nothing: id=null (or href=null, translated to id=null by some
            // TMF API versions) is rejected by the context broker.
            const filterValue = ids.length > 0 ? ids.join(',') : EMPTY_SEARCH_ID
            const limit = query.limit != null ? query.limit : (ids.length > 0 ? String(ids.length) : null)
            let newUrl = resourcePath + '?id=' + filterValue

            req.query = {
                id: filterValue
            }

            if (limit != null) {
                req.query.limit = String(limit)
                newUrl += '&limit=' + req.query.limit
            }

            req.apiUrl = newUrl
            // The TMF count only covers the ids of this page, the engine knows the real total
            req.searchTotalCount = result.total

            // TODO: Check how to avoid the call if the result is 0
            callback(null)
        }

        const returnQueryRes = (result) => {
            rewriteSearchQuery('/catalog/productOffering', result)
        }

        const returnCatalogQueryRes = (result) => {
            rewriteSearchQuery('/catalog/catalog', result)
        }

        const buildSearchPage = () => {
            let page = {}

            if (query.offset != null) {
                page.offset = query.offset
            }

            if (query.limit != null) {
                page.pageSize = query.limit
            }

            return page
        }

        const hasKeyword = query.keyword != null && String(query.keyword).trim().length > 0
        const hasCategoryFilters = query['category.id'] != null && String(query['category.id']).trim().length > 0
        const organizationId = query['relatedParty.id'] != null && String(query['relatedParty.id']).trim().length > 0
            ? String(query['relatedParty.id']).trim()
            : null

        if (catalogsPattern.test(req.path) && config.searchUrl && hasKeyword) {
            // Query to the external search engine
            let page = buildSearchPage()

            searchEngine.searchCatalog(query.keyword, page)
                .then(returnCatalogQueryRes)
                .catch(() => {
                    callback({
                        status: 400,
                        message: 'Error accessing search indexes'
                    })
                })
        } else if (offeringsPattern.test(req.path) && config.searchUrl && (hasKeyword || hasCategoryFilters)) {
            // Query to the external search engine
            let page = buildSearchPage()

            if (query.sort != null) {
                page.sort = query.sort
            }

            searchEngine.search(query.keyword, query['category.id'], page, organizationId)
                .then(returnQueryRes)
                .catch(() => {
                    callback({
                        status: 400,
                        message: 'Error accessing search indexes'
                    })
                })
        } else {
            callback(null)
        }
    }

    const indexObject = (party, body, catalog) => {
        return indexes.indexDocument('offering', body.id, {
            relatedParty: party,
            catalog: catalog,
            lifecycleStatus: body.lifecycleStatus,
            category: body.category ? body.category.map((cat) => {
                return cat.id
            }) : []
        })
    }

    const updateindex = (body) => {
        return indexes.updateDocument('offering', body.id, {
            lifecycleStatus: body.lifecycleStatus,
            category: body.category ? body.category.map((cat) => {
                return cat.id
            }) : []
        })
    }

    const filterAdhocOffers = (req) => {
        const body = req.body

        if (Array.isArray(body)) {
            req.body = body.filter((offering) => {
                let filter = true;
                if (offering.relatedParty && offering.relatedParty.length > 0) {
                    const userPartyId = req.user ? req.user.partyId : null;
                    const hasBuyer = offering.relatedParty.some((party) => {
                        return party.role && party.role.toLowerCase() === config.roles.customer.toLowerCase();
                    });

                    if (hasBuyer) {
                        const isBuyer = userPartyId != null && offering.relatedParty.some((party) => {
                            return party.id === userPartyId
                                && party.role
                                && party.role.toLowerCase() === config.roles.customer.toLowerCase();
                        });
                        const isSeller = userPartyId != null && offering.relatedParty.some((party) => {
                            return party.id === userPartyId
                                && party.role
                                && party.role.toLowerCase() === config.roles.seller.toLowerCase();
                        });

                        filter = isBuyer || isSeller;
                    }
                }
                return filter
            })
        }
    }

    const sortSearchResponse = (req, resourceName) => {
        // Ensure that the response is in the same order as in the query string
        if (!Array.isArray(req.body)) {
            return
        }

        try {
            const query = url.parse(req.apiUrl, true).query
            const filterValue = query.id || query.href
            if (!filterValue) {
                return
            }
            const refs = filterValue.split(',')

            logger.debug(`Request ids in order: ${filterValue}`);

            let sortedBody = []
            refs.forEach((itemId) => {
                let item = req.body.find((it) => it && it.id === itemId)

                if (item != null) {
                    sortedBody.push(item)
                }
            })

            req.body = sortedBody
        } catch (e) {
            logger.error('Error parsing query string for ' + resourceName + ' retrieval');
        }
    }
    //////////////////////////////////////////////////////////////////////////////////////////////
    /////////////////////////////////////////// COMMON ///////////////////////////////////////////
    //////////////////////////////////////////////////////////////////////////////////////////////

    const validators = {
        GET: [validateAllowed, processQuery, rewriteCatalogOfferingQuery, lifecycleFilter.prepare],
        POST: [utils.validateLoggedIn, validateCreation],
        PATCH: [utils.validateLoggedIn, validateUpdate],
        PUT: [utils.methodNotAllowed],
        DELETE: [utils.validateLoggedIn, validateDelete]
    };

    const checkPermissions = function(req, callback) {
        const reqValidators = [];

        for (let i in validators[req.method]) {
            reqValidators.push(validators[req.method][i].bind(this, req));
        }

        async.series(reqValidators, callback);
    };

    const getFilteredPaginationConfig = function(req) {
        const specificationPagination = lifecycleFilter.getFilteredPaginationConfig(req)
        if (specificationPagination) {
            return specificationPagination
        }

        const isGet = req.method === 'GET'
        const isCatalogList = isCatalogListRequest(req)
        const isLaunchedQuery = isLaunchedCatalogQuery(req)
        const hasRelatedParty = hasRelatedPartyFilter(req)

        if (
            !isGet ||
            !isCatalogList ||
            !isLaunchedQuery ||
            hasRelatedParty
        ) {
            logger.debug(
                'Catalog launched-offer filtered pagination disabled for URL ' + req.apiUrl +
                ': isGet=' + isGet +
                ', isCatalogList=' + isCatalogList +
                ', isLaunchedQuery=' + isLaunchedQuery +
                ', hasRelatedPartyFilter=' + hasRelatedParty
            )
            return null
        }

        logger.info('Catalog launched-offer filtered pagination enabled for URL ' + req.apiUrl)

        return {
            predicate: hasCatalogOffers
        }
    }

    const notifyPostAction = function(req, action, storeMethod, callback) {
        storeMethod(req.body, req.user, (err) => {
            if (err) {
                logger.warn(`The TMForum write for ${req.apiUrl} (${req.body && req.body.id}) succeeded, but charging backend ${action} failed: ${err.message}`);
            }
            callback(null);
        });
    };

    const executePostValidation = function(req, callback) {
        if (req.status == null || req.status < 200 || req.status >= 300) {
            return callback(null);
        }

        const path = (req.apiUrl || '').split('?')[0];
        let body;

        if (req.method == 'DELETE' && req.extraData && req.extraData.deletedAsset) {
            return cleanUpDeletedAsset(req).then(() => callback(null));
        }

        if (req.method == 'GET' && req.apiUrl.indexOf('/productOffering') > -1) {
            sortSearchResponse(req, 'offering')
            filterAdhocOffers(req);

            return callback(null)
        } else if (req.method == 'GET' && catalogsPattern.test(req.apiUrl.split('?')[0])) {
            sortSearchResponse(req, 'catalog')

            return callback(null)
        } else if (req.method == 'POST' && categoriesPattern.test(req.apiUrl)) {
            body = req.body
            const hasParentId = !!body && Object.prototype.hasOwnProperty.call(body, 'parentId');
            const parentIdEmpty =
                !hasParentId ||
                body.parentId == null ||
                (typeof body.parentId === 'string' && body.parentId.trim() === '');
            const shouldAttachToDefaultCatalog = !!body && body.isRoot === true && parentIdEmpty;

            if (!shouldAttachToDefaultCatalog) {
                return callback(null);
            }

            retrieveAsset(`/catalog/${config.defaultId}`, function(err, result) {
            if (err) {
                if (err.status == 404) {
                    callback({
                        status: 400,
                        message: 'Missing default catalog in the system'
                    });
                } else {
                    callback({
                        status: 500,
                        message: 'Error with default catalog in the system'
                    });
                }
            } else {
                let dftCategory = result.body.category
                if (!dftCategory) {
                    dftCategory = []
                }
                dftCategory.push({id: body.id, href: body.href, name: body.name})
                updateAsset(`/catalog/${config.defaultId}`, {category: dftCategory}, function(err, result){
                    if (err){
                        callback({
                            status: 500,
                            message: 'Error adding the category to default catalog'
                        })
                    } else{
                        callback(null)
                    }
                })
            }
        })
        } else if (req.method == 'PATCH' && categoryPattern.test(req.apiUrl)) {
            body = req.body
            const lifecycleStatus =
                !!body && !!body.lifecycleStatus && typeof body.lifecycleStatus === 'string'
                    ? body.lifecycleStatus.toLowerCase()
                    : null;
            const shouldDetachFromDefaultCatalog =
                lifecycleStatus === RETIRED_STATE || lifecycleStatus === OBSOLETE_STATE;
            const categoryId = !!body && !!body.id ? body.id : null;

            if (!shouldDetachFromDefaultCatalog || !categoryId) {
                return callback(null);
            }

            retrieveAsset(`/catalog/${config.defaultId}`, function(err, result) {
                if (err) {
                    if (err.status == 404) {
                        callback({
                            status: 400,
                            message: 'Missing default catalog in the system'
                        });
                    } else {
                        callback({
                            status: 500,
                            message: 'Error with default catalog in the system'
                        });
                    }
                } else {
                    let dftCategory = result.body.category
                    if (!Array.isArray(dftCategory)) {
                        dftCategory = []
                    }
                    const updatedCategory = dftCategory.filter((category) => category.id !== categoryId)
                    if (updatedCategory.length === dftCategory.length) {
                        return callback(null)
                    }
                    updateAsset(`/catalog/${config.defaultId}`, {category: updatedCategory}, function(err){
                        if (err){
                            callback({
                                status: 500,
                                message: 'Error removing the category from default catalog'
                            })
                        } else{
                            callback(null)
                        }
                    })
                }
            })
        } else if (req.method == 'POST' && productsPattern.test(path)) {
            notifyPostAction(req, 'post-create', storeClient.postCreateProduct, callback);
        } else if (req.method == 'POST' && offeringsPattern.test(path)) {
            let catalog = '';
            body = req.body

            if (req.url.indexOf('/catalog/catalog/') > -1) {
                catalog = req.url.split('/')[3];
            }

            indexObject(req.user.partyId, body, catalog).then(() => {
            }).catch((err)=>{
            }).finally(() => {
                notifyPostAction(req, 'post-create', storeClient.postCreateOffering, callback);
            })
        } else if ((req.method == 'PATCH' || req.method == 'PUT') && offeringPattern.test(path)) {
            body = req.body;
            updateindex(body).then(() => {
            }).catch((err) => {
            }).finally(() => {
                notifyPostAction(req, 'post-update', storeClient.postUpdateOffering, callback);
            })
        } else if (req.method == 'PATCH' && productPattern.test(path)) {
            notifyPostAction(req, 'post-update', storeClient.postUpdateProduct, () => {
                const removedCharacteristicIds = req.extraData && req.extraData.removedProductSpecCharacteristicIds;
                const productSpecificationId = req.extraData && req.extraData.productSpecificationId;

                if (productSpecificationId && Array.isArray(removedCharacteristicIds) && removedCharacteristicIds.length > 0) {
                    removeDeletedCharacteristicsFromPrices(productSpecificationId, removedCharacteristicIds)
                        .then(() => callback(null))
                        .catch(callback);
                } else {
                    callback(null);
                }
            });
        } else {
            callback(null)
        }
    };

    const handleAPIError = function(req, callback) {
        callback(null);
    };

    const checkOfferingLaunch = function(req, res) {
        const offeringId = req.params.id;
        retrieveAsset(`/productOffering/${offeringId}`, function(err, result) {
            if (err) {
                res.status(err.status || 500).json({ error: 'The product offering cannot be retrieved' });
            } else {
                canOfferingBeLaunched(result.body).then((errors) => {
                    res.json({ canBeLaunched: errors.length === 0, errors });
                });
            }
        });
    };

    return {
        checkPermissions: checkPermissions,
        executePostValidation: executePostValidation,
        getFilteredPaginationConfig: getFilteredPaginationConfig,
        handleAPIError: handleAPIError,
        retrieveCatalog: retrieveCatalog,
        checkOfferingLaunch: checkOfferingLaunch,
    };
})();

exports.catalog = catalog;
