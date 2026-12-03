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

const axios = require('axios')
const config = require('../config')
const utils = require('../lib/utils')
const analyticsDashboards = require('../lib/analyticsDashboards')

const logger = require('./../lib/logger').logger.getLogger('Analytics')

function analytics() {
    const normalizeNonEmptyString = function(value) {
        if (typeof value !== 'string') {
            return null
        }

        const normalized = value.trim()
        return normalized.length > 0 ? normalized : null
    }

    const getDashboards = function() {
        return Array.isArray(config.analyticsDashboards) ? config.analyticsDashboards : []
    }

    // A user can access a dashboard if it is open to all users or if the
    // user has any of its roles. Role keys are resolved through config.roles
    const canAccessDashboard = function(user, dashboard) {
        return dashboard.roles.some((roleKey) => {
            if (roleKey === analyticsDashboards.ROLE_ALL) {
                return true
            }

            const roleName = config.roles[roleKey]
            return typeof roleName === 'string' && roleName.length > 0 && utils.hasRole(user, roleName)
        })
    }

    const makeSupersetRequest = async function(method, path, data, headers) {
        const requestPath = path.charAt(0) === '/' ? path : `/${path}`
        const response = await axios.request({
            method: method,
            url: `${config.analyticsSuperset.url.replace(/\/+$/, '')}${requestPath}`,
            data: data,
            headers: headers
        })

        return response
    }

    const createGuestToken = async function(req, dashboardId) {
        const response = await makeSupersetRequest(
            'POST',
            config.analyticsSuperset.guestTokenPath,
            {
                dashboard: dashboardId
            },
            {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${req.user.accessToken}`
            }
        )

        return response.data.token
    }

    const validateRequest = function(req) {
        if (config.analyticsEnabled !== true) {
            return {
                status: 403,
                error: 'Analytics is disabled'
            }
        }

        let body
        try {
            body = JSON.parse(req.body)
        } catch (e) {
            return {
                status: 400,
                error: 'Invalid body'
            }
        }

        const dashboardId = normalizeNonEmptyString(body != null ? body.dashboardId : null)

        if (!dashboardId) {
            return {
                status: 400,
                error: 'A dashboardId is required'
            }
        }

        const dashboard = getDashboards().find((entry) => entry.dashboardId === dashboardId)

        if (!dashboard) {
            return {
                status: 404,
                error: 'Analytics dashboard not found'
            }
        }

        if (!canAccessDashboard(req.user, dashboard)) {
            return {
                status: 403,
                error: 'You are not authorized to access this dashboard'
            }
        }

        if (
            !normalizeNonEmptyString(config.analyticsSuperset.url) ||
            !normalizeNonEmptyString(config.analyticsSuperset.guestTokenPath)
        ) {
            return {
                status: 500,
                error: 'Analytics service is not configured'
            }
        }

        return {
            dashboardId: dashboardId
        }
    }

    // Returns the dashboards the user can access, in the configured order
    const getDashboardList = function(req, res) {
        if (config.analyticsEnabled !== true) {
            return res.status(403).json({ error: 'Analytics is disabled' })
        }

        const dashboards = getDashboards()
            .filter((dashboard) => canAccessDashboard(req.user, dashboard))
            .map((dashboard) => ({
                dashboardId: dashboard.dashboardId,
                label: dashboard.label
            }))

        return res.status(200).json(dashboards)
    }

    const getGuestToken = async function(req, res) {
        const validation = validateRequest(req)

        if (validation.error) {
            return res.status(validation.status).json({ error: validation.error })
        }

        try {
            const token = await createGuestToken(req, validation.dashboardId)

            if (!token) {
                return res.status(502).json({ error: 'Superset guest token not found in response' })
            }

            return res.status(200).json({
                dashboardId: validation.dashboardId,
                token: token
            })
        } catch (err) {
            if (err.status) {
                return res.status(err.status).json({ error: err.message })
            }

            const status = err.response ? err.response.status : null
            const message = status ? `Superset guest token request failed with HTTP ${status}` : err.message
            logger.error(message)
            return res.status(502).json({ error: 'It was not possible to generate the analytics guest token' })
        }
    }

    return {
        getDashboardList: getDashboardList,
        getGuestToken: getGuestToken
    }
}

exports.analytics = analytics
