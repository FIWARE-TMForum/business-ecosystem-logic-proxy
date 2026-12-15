/* Copyright (c) 2023 Future Internet Consulting and Development Solutions S.L.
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
const utils = require('./../../lib/utils')
const tmfUtils = require('./../../lib/tmfUtils')
const equal = require('deep-equal')
const storeClient = require('./../../lib/store').storeClient
const logger = require('./../../lib/logger').logger.getLogger('serviceCatalog')
const { createSpecificationLifecycleFilter } = require('./../../lib/specificationLifecycleFilter')


const serviceCatalog = (function() {
    const lifecycleFilter = createSpecificationLifecycleFilter('serviceSpecification');

    const validateRetrieving = function(req, callback) {
        // Check if the request is a list of service specifications
        if (req.path.endsWith('serviceSpecification') && req.user != null) {
            return tmfUtils.filterRelatedPartyFields(req, (err) => {
                if (err) {
                    return callback(err)
                }

                tmfUtils.ensureRelatedPartyIncluded(req, callback)
            });
        } else {
            callback(null);
        }
        // validate if a service specification is returned only by the owner
    };

    const getResourceAPIUrl = function(path) {
        const resPath = path.replace(`/${config.endpoints.service.path}/`, '')

        return utils.getAPIURL(
            config.endpoints.service.appSsl,
            config.endpoints.service.host,
            config.endpoints.service.port,
            `${config.endpoints.service.apiPath}/${resPath}`
        );
    };

    const retrieveAsset = function(path, callback) {
        const uri = getResourceAPIUrl(path);

        axios.get(uri).then((response) => {
            if (response.status >= 400) {
                callback({
                    status: response.status
                });
            } else {
                callback(null, {
                    status: response.status,
                    body: response.data
                });
            }
        }).catch((err) => {
            let errCb = {
                status: err.status
            }

            if (err.response) {
                errCb = {
                    status: err.response.status
                }
            }
            callback(errCb);
        })
    };

    const getPrevVersion = function(req, callback) {
        retrieveAsset(req.apiUrl, (err, response) => {
            if (err) {
                if (err.status === 404) {
                    callback({
                        status: 404,
                        message: 'The required service does not exist'
                    });
                } else {
                    callback({
                        status: 500,
                        message: 'The required service cannot be created/updated'
                    });
                }
            } else {
                req.prevBody = response.body
                callback(null)
            }
        });
    }

    const parseBody = function (req, callback) {
        try {
            req.parsedBody = JSON.parse(req.body);
        } catch (e) {
            callback({
                status: 400,
                message: 'The provided body is not a valid JSON'
            });

            return; // EXIT
        }
        callback(null)
    }

    const validateOwnerSeller = function(req, callback) {
        if (!tmfUtils.hasPartyRole(req, req.prevBody.relatedParty, config.roles.seller) || !utils.hasRole(req.user, config.roles.seller)) {
            callback({
                status: 403,
                message: 'Unauthorized to update non-owned/non-seller services'
            });
        } else {
            callback(null)
        }
    };

    const validateOwnerSellerPost = function(req, callback) {
        const body = req.parsedBody
        if (!tmfUtils.hasPartyRole(req, body.relatedParty, config.roles.seller) || !utils.hasRole(req.user, config.roles.seller)) {
            callback({
                status: 403,
                message: 'Unauthorized to create non-owned/non-seller service specs'
            });
        } else {
            callback(null)
        }
    };

    const validateFields = function(req, callback) {
        const serviceSpec = req.parsedBody
        if(serviceSpec && serviceSpec.name!==null && serviceSpec.name!==undefined){ // serviceSpec.name === '' should enter here
            const errorMessage = tmfUtils.validateNameField(serviceSpec.name, 'Service spec');
            if (errorMessage) {
                return callback({
                    status: 422,
                    message: errorMessage
                });
            }
        } else if(serviceSpec && req.method === 'POST'){ // serviceSpec.name is null or undefined and it is a POST request
            return callback({
                status: 422,
                message: 'Service spec name is mandatory'
            });
        }
        if (serviceSpec && serviceSpec.description) {
            const errorMessage = tmfUtils.validateDescriptionField(serviceSpec.description, 'Service spec');
            if (errorMessage) {
                return callback({
                    status: 422,
                    message: errorMessage
                });
            }
        }
        callback(null)
    }


    const getServiceSpecs = function (ref, fields, callback){
        const endpoint = config.endpoints.catalog
        const specPath = `/productSpecification?serviceSpecification.id=${ref}&fields=${fields}`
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

    const validateUpdate = function(req, callback) {
        const body = req.parsedBody
        const prevBody = req.prevBody

        if (body != null && Object.prototype.hasOwnProperty.call(body, 'relatedParty')) {
            const sortParty = (p1, p2) =>
                String(p1?.id).localeCompare(String(p2?.id)) ||
                String(p1?.role).localeCompare(String(p2?.role))

            if (!Array.isArray(body.relatedParty) || !Array.isArray(prevBody.relatedParty) ||
                !equal(prevBody.relatedParty.slice().sort(sortParty), body.relatedParty.slice().sort(sortParty))) {
                return callback({
                    status: 409,
                    message: 'The field "relatedParty" can not be modified'
                })
            }
        }

        // Check the lifecycle updates
        if (body.lifecycleStatus != null && !tmfUtils.isValidStatusTransition(prevBody.lifecycleStatus, body.lifecycleStatus)) {
            // The status is being updated
            return callback({
                status: 400,
                message: `Cannot transition from lifecycle status ${prevBody.lifecycleStatus} to ${body.lifecycleStatus}`
            })
        }
        if (prevBody.lifecycleStatus && prevBody.lifecycleStatus.toLowerCase() !== 'retired' && 
            body.lifecycleStatus && body.lifecycleStatus.toLowerCase() === 'retired'){

            getServiceSpecs(prevBody.id, 'lifecycleStatus', function (err, response){
                if(err) {
                    callback(err)
                } else {
                    const data = response.body
                    let allRetObs = true
                    for (let prodSpec of data){
                        if(prodSpec.lifecycleStatus.toLowerCase() !== 'retired' && prodSpec.lifecycleStatus.toLowerCase() !== 'obsolete'){
                            allRetObs = false
                            break;
                        }
                    }
                    if(allRetObs){
                        callback(null)
                    }
                    else {
                        callback({
                            status: 409,
                            message: `Cannot retire a service spec without retiring all service specs linked with it`
                        })
                    }
                }
            })
        } else {
            callback(null)
        }
    }

    const validateService = function(req, callback) {
        const isUpdate = req.method === 'PATCH'
        // PATCH replaces supplied collections and preserves omitted fields.
        // Keep the stored id even when the caller supplies a different one.
        const service = isUpdate
            ? Object.assign({}, req.prevBody, req.parsedBody, { id: req.prevBody.id })
            : req.parsedBody

        storeClient.validateService(isUpdate ? 'update' : 'create', service, req.user, callback)
    }

    // Active service specs behave as drafts, so they can be removed while no product spec uses them
    const validateDeletion = function(req, callback) {
        if (!tmfUtils.isActive(req.prevBody)) {
            return callback({
                status: 409,
                message: 'Only service specs in Active state can be deleted'
            });
        }

        tmfUtils.hasReferences([{
            endpoint: config.endpoints.catalog,
            path: `/productSpecification?serviceSpecification.id=${req.prevBody.id}`
        }]).then((referenced) => {
            if (referenced) {
                return callback({
                    status: 409,
                    message: 'The service spec cannot be deleted because it is used by product specs'
                });
            }
            callback(null);
        }).catch(() => {
            callback({
                status: 500,
                message: 'It was not possible to check if the service spec is in use'
            });
        });
    };

    const validators = {
        GET: [validateRetrieving, lifecycleFilter.prepare],
        POST: [utils.validateLoggedIn, parseBody, validateOwnerSellerPost, validateFields, validateService],
        PATCH: [utils.validateLoggedIn, parseBody, getPrevVersion, validateUpdate, validateOwnerSeller, validateFields, validateService],
        PUT: [utils.methodNotAllowed],
        DELETE: [utils.validateLoggedIn, getPrevVersion, validateOwnerSeller, validateDeletion]
    };

    const checkPermissions = function(req, callback) {
        const reqValidators = [];

        for (let i in validators[req.method]) {
            reqValidators.push(validators[req.method][i].bind(this, req));
        }

        async.series(reqValidators, callback);
    };

    const executePostValidation = function(response, callback) {
        const path = (response.apiUrl || '').split('?')[0];
        const collection = path.endsWith('/serviceSpecification');
        const item = /\/serviceSpecification\/[^/]+$/.test(path);
        const action = response.method === 'POST' && collection ? 'post-create'
            : response.method === 'PATCH' && item ? 'post-update' : null;

        if (!action || response.status < 200 || response.status >= 300 || response.status == null) {
            return callback(null);
        }

        storeClient.validateService(action, response.body, response.user, (err) => {
            if (err) {
                logger.warn(`The TMForum service specification ${response.body && response.body.id} write succeeded, but charging backend ${action} failed: ${err.message}`);
            }
            callback(null);
        });
    };

    const handleAPIError = function(res, callback) {
        callback(null);
    };

    return {
        checkPermissions: checkPermissions,
        executePostValidation: executePostValidation,
        getFilteredPaginationConfig: lifecycleFilter.getFilteredPaginationConfig,
        handleAPIError: handleAPIError
    }
})();

exports.serviceCatalog = serviceCatalog;
