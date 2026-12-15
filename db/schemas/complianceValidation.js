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

const mongoose = require('mongoose');
const Schema = mongoose.Schema;

// Tracks product specifications with an external compliance validation in progress.
// Entries intentionally have no TTL: the external process involves manual work that
// may take days, and a stuck entry must stay so the provider contacts support.
// Entries are removed when the certificate is uploaded or manually by an admin.
const complianceValidationSchema = new Schema({
    specId: { type: String, required: true },
    partyId: { type: String, required: true },
    requestedAt: { type: Date, default: Date.now }
});

complianceValidationSchema.index({ specId: 1 }, { unique: true });

module.exports = mongoose.model('ComplianceValidation', complianceValidationSchema);
