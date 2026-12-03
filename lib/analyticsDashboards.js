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

// Normalization of the analytics dashboards list. This module must not
// require config.js, since config.js uses it to validate its env defaults.

const ROLE_ALL = 'all'

// Role keys accepted in a dashboard entry. Except for 'all', each key is
// resolved to the actual role name through config.roles[key].
const ROLE_KEYS = [ROLE_ALL, 'seller', 'orgAdmin', 'admin']

// Dashboards of the previous fixed-slot config, converted to list entries.
const LEGACY_DASHBOARDS = [
    { key: 'businessInsightsNonLear', label: 'Traffic Analysis', roles: ['seller'] },
    { key: 'businessInsightsLear', label: 'Financial Analysis', roles: ['orgAdmin'] },
    { key: 'usageMonitor', label: 'Usage Monitor', roles: ['admin'] }
]

const normalizeNonEmptyString = function(value) {
    if (typeof value !== 'string') {
        return null
    }

    const normalized = value.trim()
    return normalized.length > 0 ? normalized : null
}

const isLegacyDashboards = function(value) {
    return value != null && typeof value === 'object' && !Array.isArray(value)
}

const convertLegacyDashboards = function(legacy) {
    const dashboards = []

    LEGACY_DASHBOARDS.forEach((slot) => {
        const dashboardId = normalizeNonEmptyString(legacy[slot.key])
        if (dashboardId == null) {
            return
        }

        // The same dashboard may have been configured in several slots
        const existing = dashboards.find((dashboard) => dashboard.dashboardId === dashboardId)
        if (existing) {
            slot.roles.forEach((role) => {
                if (existing.roles.indexOf(role) < 0) {
                    existing.roles.push(role)
                }
            })
            return
        }

        dashboards.push({
            label: slot.label,
            dashboardId: dashboardId,
            roles: slot.roles.slice()
        })
    })

    return dashboards
}

/**
 * Validates and normalizes a list of analytics dashboards.
 * @param {*} value List of { label, dashboardId, roles } entries
 * @param {Object} options allowLegacy: also accept the previous fixed-slot object
 * @returns {{errors: string[], value: Array|null}}
 */
const normalizeDashboards = function(value, options) {
    const allowLegacy = options != null && options.allowLegacy === true

    if (allowLegacy && isLegacyDashboards(value)) {
        return { errors: [], value: convertLegacyDashboards(value) }
    }

    if (!Array.isArray(value)) {
        return { errors: ['analyticsDashboards must be a list'], value: null }
    }

    const errors = []
    const dashboards = []
    const seenIds = []

    value.forEach((entry, index) => {
        const prefix = `analyticsDashboards[${index}]`

        if (entry == null || typeof entry !== 'object' || Array.isArray(entry)) {
            errors.push(`${prefix} must be an object`)
            return
        }

        const label = normalizeNonEmptyString(entry.label)
        if (label == null) {
            errors.push(`${prefix}.label is required and must be non-empty`)
        }

        const dashboardId = normalizeNonEmptyString(entry.dashboardId)
        if (dashboardId == null) {
            errors.push(`${prefix}.dashboardId is required and must be non-empty`)
        } else if (seenIds.indexOf(dashboardId) >= 0) {
            errors.push(`${prefix}.dashboardId is duplicated`)
        } else {
            seenIds.push(dashboardId)
        }

        let roles = []
        if (!Array.isArray(entry.roles) || entry.roles.length === 0) {
            errors.push(`${prefix}.roles must be a non-empty list`)
        } else {
            entry.roles.forEach((role) => {
                if (ROLE_KEYS.indexOf(role) < 0) {
                    errors.push(`${prefix}.roles contains an unknown role: ${role}`)
                } else if (roles.indexOf(role) < 0) {
                    roles.push(role)
                }
            })
        }

        // 'all' already includes every other role
        if (roles.indexOf(ROLE_ALL) >= 0) {
            roles = [ROLE_ALL]
        }

        dashboards.push({
            label: label,
            dashboardId: dashboardId,
            roles: roles
        })
    })

    if (errors.length > 0) {
        return { errors: errors, value: null }
    }

    return { errors: [], value: dashboards }
}

module.exports = {
    ROLE_ALL: ROLE_ALL,
    ROLE_KEYS: ROLE_KEYS,
    normalizeDashboards: normalizeDashboards
}
