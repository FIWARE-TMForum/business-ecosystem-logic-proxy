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

const ComplianceValidation = require('../db/schemas/complianceValidation');

const MONGO_DUPLICATE_KEY = 11000;

const complianceValidationCache = (function() {
    /**
     * Marks a product specification as being validated. The insert is atomic thanks
     * to the unique index on specId, so concurrent requests cannot both succeed.
     * Throws { status: 409 } if the product specification is already locked.
     */
    const lock = async function(specId, partyId) {
        try {
            await ComplianceValidation.create({
                specId: specId,
                partyId: partyId,
                requestedAt: new Date()
            });
        } catch (err) {
            if (err && err.code === MONGO_DUPLICATE_KEY) {
                throw {
                    status: 409,
                    message: 'Product specification validation already in progress'
                };
            }
            throw err;
        }
    };

    /**
     * Removes the validation entry. Returns true if an entry was removed.
     */
    const release = async function(specId) {
        const result = await ComplianceValidation.deleteOne({ specId: specId });
        return !!(result && result.deletedCount > 0);
    };

    /**
     * Returns the validation entry of the given product specification requested
     * by the given party, or null.
     */
    const getByOwner = async function(specId, partyId) {
        return ComplianceValidation.findOne({ specId: specId, partyId: partyId }).lean();
    };

    return {
        lock: lock,
        release: release,
        getByOwner: getByOwner
    };
})();

exports.complianceValidationCache = complianceValidationCache;
