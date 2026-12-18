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

const charging = (function() {
    // Endpoints only meant to be called by the proxy itself, never by clients.
    // notify and notify/compliance send emails to any organization (and to the compliance
    // team) and have no auth in the backend.
    // notify/configured is the public contact-us channel and must stay reachable
    const isPrivatePath = function(path) {
        return path.indexOf('api/ordermanagement/orders/refund') >= 0 ||
            /api\/ordermanagement\/notify(\/compliance)?\/?$/.test(path);
    };

    const normalizePath = function(apiUrl) {
        let path = String(apiUrl || '').split('?')[0];

        try {
            path = decodeURIComponent(path);
        } catch (e) {
            // Malformed encoding, check the raw path
        }

        return path.replace(/\\/g, '/').replace(/\/{2,}/g, '/').toLowerCase();
    };

    const checkPermissions = function(req, callback) {
        const path = normalizePath(req.apiUrl);

        if (isPrivatePath(path)) {
            callback({
                status: 403,
                message: 'This API is private'
            });
        } else {
            callback(null);
        }
    };

    return {
        checkPermissions: checkPermissions
    };
})();

exports.charging = charging;
