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

const axios = require('axios');
const logger = require('./../lib/logger').logger.getLogger('Compliance');
const complianceClient = require('./../lib/compliance').complianceClient;
const complianceValidationCache = require('./../lib/complianceValidationCache').complianceValidationCache;
const storeClient = require('./../lib/store').storeClient;
const tmfUtils = require('./../lib/tmfUtils');
const utils = require('./../lib/utils');

const compliance = (function() {
    const serializeForLog = function(value) {
        try {
            return JSON.stringify(value);
        } catch (_) {
            return String(value);
        }
    };

    const parseBody = function(body) {
        if (body == null) {
            return null;
        }

        if (typeof body === 'string') {
            return JSON.parse(body);
        }

        if (typeof body === 'object') {
            return body;
        }

        return null;
    };

    const getProductSpecUrl = function(specId) {
        return `${utils.getAPIProtocol('catalog')}://${utils.getAPIHost('catalog')}:${utils.getAPIPort('catalog')}${utils.getAPIPath('catalog')}/productSpecification/${encodeURIComponent(specId)}`;
    };

    // Loads the stored product specification, the body sent by the client is not trusted
    const getProductSpecification = async function(specId) {
        try {
            const response = await axios.request({
                url: getProductSpecUrl(specId),
                method: 'GET'
            });
            return response.data;
        } catch (err) {
            if (err && err.response) {
                if (err.response.status === 404) {
                    throw { status: 404, message: 'Product specification not found' };
                }

                throw {
                    status: err.response.status,
                    message: 'Error retrieving product specification',
                    body: err.response.data
                };
            }

            throw { status: 504, message: 'Catalog API unreachable' };
        }
    };

    const sendError = function(res, err, defaultMessage) {
        const status = err && err.status ? err.status : 500;

        if (err && err.body) {
            return res.status(status).json(err.body);
        }

        return res.status(status).json({
            error: err && err.message ? err.message : defaultMessage
        });
    };

    const VALIDATION_REQUESTED_SUBJECT = 'Compliance profile validation requested';

    const escapeHtml = function(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    };

    // The email is sent as-is by the charging backend, so every value is escaped here
    const buildValidationRequestedMessage = function(productSpecification, requestedAt) {
        const spec = productSpecification || {};
        const rows = [
            ['Product name', spec.name],
            ['Version', spec.version],
            ['Product specification ID', spec.id],
            ['Requested at', requestedAt.toISOString()]
        ]
            .filter((row) => row[1] != null && String(row[1]).length > 0)
            .map((row) => `<li><strong>${escapeHtml(row[0])}:</strong> ${escapeHtml(row[1])}</li>`)
            .join('');

        const productName = spec.name ? ` for <strong>${escapeHtml(spec.name)}</strong>` : '';

        return [
            `<p>We have received your request to validate the compliance profile${productName}.</p>`,
            `<ul>${rows}</ul>`,
            '<p>The validation is now in progress. You will be able to check its status in the marketplace, ',
            'and no new validation can be requested for this product until the current one finishes.</p>'
        ].join('');
    };

    // Best effort: the provider email is never awaited and any failure is only logged,
    // so it cannot block or alter the validation response
    const notifyProvider = function(requestId, partyId, productSpecification, requestedAt) {
        new Promise((resolve, reject) => {
            storeClient.notifyOrganization(
                partyId,
                VALIDATION_REQUESTED_SUBJECT,
                buildValidationRequestedMessage(productSpecification, requestedAt),
                (err) => (err ? reject(err) : resolve())
            );
        })
            .then(() => {
                logger.info(`[${requestId}] Compliance validation notification sent to ${partyId}`);
            })
            .catch((err) => {
                const status = err && err.status ? ` status=${err.status}` : '';
                logger.warn(
                    `[${requestId}] Error sending compliance validation notification to ${partyId}:${status} ${err && err.message}`
                );
            });
    };

    const requestCertificate = async function(req, res) {
        const requestId = req && req.id ? req.id : 'n/a';
        logger.debug(`[${requestId}] Compliance endpoint called with bodyType=${typeof req.body}`);

        if (!req.user) {
            logger.warn(`[${requestId}] Compliance request rejected: missing credentials`);
            return res.status(401).json({ error: 'Missing credentials' });
        }
        // The validation uses organization profile info (address, website...), so
        // only users acting on behalf of an organization can request it
        if (!utils.isOrganization(req)) {
            logger.warn(`[${requestId}] Compliance request rejected: requester is not an organization`);
            return res.status(403).json({
                error: 'Compliance validations can only be requested on behalf of an organization'
            });
        }

        logger.debug(
            `[${requestId}] Authenticated user context partyId=${req.user.partyId || 'unknown'} userId=${req.user.userId || req.user.id || 'unknown'}`
        );

        let body;
        try {
            body = parseBody(req.body);
        } catch (_) {
            logger.warn(`[${requestId}] Compliance request rejected: invalid body`);
            return res.status(400).json({ error: 'Invalid body' });
        }

        if (!body || typeof body.id !== 'string' || body.id.trim().length === 0) {
            logger.warn(`[${requestId}] Compliance request rejected: missing product specification id`);
            return res.status(400).json({ error: 'Invalid body' });
        }

        const specId = body.id.trim();

        let productSpecification;
        try {
            productSpecification = await getProductSpecification(specId);
        } catch (err) {
            logger.warn(`[${requestId}] Compliance request rejected: ${err.message}`);
            return sendError(res, err, 'Error retrieving product specification');
        }

        if (!productSpecification || !tmfUtils.isOwner(req, productSpecification)) {
            logger.warn(`[${requestId}] Compliance request rejected: user is not the owner of ${specId}`);
            return res.status(403).json({
                error: 'You are not authorized to request the validation of this product specification'
            });
        }

        logger.info(`[${requestId}] Processing compliance request for product specification: ${specId}`);
        logger.debug(
            `[${requestId}] Product specification summary name=${productSpecification.name || ''}, version=${productSpecification.version || ''}, relatedPartyCount=${Array.isArray(productSpecification.relatedParty) ? productSpecification.relatedParty.length : 0}, characteristicCount=${Array.isArray(productSpecification.productSpecCharacteristic) ? productSpecification.productSpecCharacteristic.length : 0}`
        );

        try {
            await complianceValidationCache.lock(specId, req.user.partyId);
        } catch (err) {
            if (err && err.status === 409) {
                logger.warn(`[${requestId}] Compliance request rejected: validation already in progress for ${specId}`);
                return res.status(409).json({ error: err.message });
            }

            logger.error(`[${requestId}] Error saving compliance validation entry: ${err && err.message}`);
            return res.status(500).json({ error: 'Error registering the compliance validation request' });
        }

        try {
            const response = await complianceClient.requestProductOfferingCertificate(
                productSpecification,
                req.user.accessToken
            );

            logger.info(`[${requestId}] Compliance request completed with status ${response.status}`);
            logger.debug(
                `[${requestId}] Compliance response headers keys=${serializeForLog(response && response.headers ? Object.keys(response.headers) : [])}`
            );

            notifyProvider(requestId, req.user.partyId, productSpecification, new Date());

            return res.status(response.status).json(response.body);
        } catch (err) {
            logger.error(`[${requestId}] Error requesting product offering compliance certificate: ${err.message}`);
            logger.debug(
                `[${requestId}] Compliance error payload=${serializeForLog(err && err.body ? err.body : {})}`
            );

            // The validation was not started, so the provider must be able to retry
            try {
                await complianceValidationCache.release(specId);
            } catch (releaseErr) {
                logger.error(
                    `[${requestId}] Error releasing compliance validation entry for ${specId}: ${releaseErr && releaseErr.message}`
                );
            }

            return sendError(res, err, 'Unexpected error requesting compliance certificate');
        }
    };

    const getValidationStatus = async function(req, res) {
        if (!req.user) {
            return res.status(401).json({ error: 'Missing credentials' });
        }

        const specId = req.params.specId;

        try {
            // Only entries requested by the caller party are returned, so the status
            // of products owned by others is not disclosed
            const entry = await complianceValidationCache.getByOwner(specId, req.user.partyId);

            if (!entry) {
                return res.status(200).json({ specId: specId, inProgress: false });
            }

            return res.status(200).json({
                specId: specId,
                inProgress: true,
                requestedAt: entry.requestedAt
            });
        } catch (err) {
            logger.error(`Error retrieving compliance validation status for ${specId}: ${err && err.message}`);
            return res.status(500).json({ error: 'Error retrieving the compliance validation status' });
        }
    };

    const cancelValidation = async function(req, res) {
        if (!req.user) {
            return res.status(401).json({ error: 'Missing credentials' });
        }

        if (!utils.isAdmin(req.user)) {
            return res.status(403).json({ error: 'You are not authorized to cancel compliance validations' });
        }

        const specId = req.params.specId;

        try {
            const removed = await complianceValidationCache.release(specId);

            if (!removed) {
                return res.status(404).json({ error: 'No compliance validation in progress for the product specification' });
            }

            logger.info(`Compliance validation entry for ${specId} removed by admin ${req.user.id || 'unknown'}`);
            return res.status(204).end();
        } catch (err) {
            logger.error(`Error removing compliance validation entry for ${specId}: ${err && err.message}`);
            return res.status(500).json({ error: 'Error removing the compliance validation' });
        }
    };

    return {
        requestCertificate: requestCertificate,
        getValidationStatus: getValidationStatus,
        cancelValidation: cancelValidation
    };
})();

exports.compliance = compliance;
