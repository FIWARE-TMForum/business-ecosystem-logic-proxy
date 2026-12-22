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

const axios = require('axios')
const config = require('../config')
const utils = require('./utils')

const searchEngine = (() => {

    const getCategoryName = async (categoryId) => {
        const url = utils.getAPIURL(
            config.endpoints.catalog.appSsl,
            config.endpoints.catalog.host,
            config.endpoints.catalog.port,
            `${config.endpoints.catalog.apiPath}/category/${categoryId}`
        );

        const cat = await axios.get(url)
        return cat.data.name
    }

    const parseCategoryFilters = (categories) => {
        const parsed = {
            categoryIds: [],
            dynamicFilters: {}
        }

        if (categories == null || categories === '') {
            return parsed
        }

        categories.split(',').forEach((rawToken) => {
            const token = rawToken.trim()
            const separatorIndex = token.indexOf('::')

            if (token.length === 0) {
                return
            }

            if (separatorIndex <= 0 || separatorIndex >= token.length - 2) {
                parsed.categoryIds.push(token)
                return
            }

            const key = token.slice(0, separatorIndex).trim()
            const value = token.slice(separatorIndex + 2).trim()

            if (!key || !value) {
                parsed.categoryIds.push(token)
                return
            }

            if (!parsed.dynamicFilters[key]) {
                parsed.dynamicFilters[key] = []
            }
            parsed.dynamicFilters[key].push(value)
        })

        return parsed
    }

    const parseSort = (sort) => {
        if (sort === 'name') {
            return 'productOfferingName,asc'
        }

        if (sort === 'lastUpdate') {
            return 'productOfferingLastUpdate,asc'
        }

        if (sort === '-lastUpdate') {
            return 'productOfferingLastUpdate,desc'
        }

        return null
    }

    const addPaging = (queryParams, page) => {
        page = page || {}

        if (page.offset != null && page.pageSize != null) {
            // Calculate the page
            let pageN = Math.floor(parseInt(page.offset) / parseInt(page.pageSize))
            queryParams.set('page', pageN)
            queryParams.set('size', page.pageSize)
        }
    }

    const TOTAL_COUNT_HEADER = 'x-total-count'

    // The engine reports the number of matches in X-Total-Count. It is kept so the
    // proxy can return it instead of the count of the id-filtered TMF query.
    const readTotalCount = (headers) => {
        const raw = headers ? headers[TOTAL_COUNT_HEADER] : null

        if (raw == null || String(raw).trim() === '') {
            return undefined
        }

        const total = Number(raw)
        return Number.isInteger(total) && total >= 0 ? total : undefined
    }

    const toSearchResult = (resp) => {
        const responseData = Array.isArray(resp.data) ? resp.data : []

        return {
            hits: responseData.map((res) => {
                return {
                    id: res.id
                }
            }),
            total: readTotalCount(resp.headers)
        }
    }

    const addQueryString = (url, queryParams) => {
        const queryString = queryParams.toString().replace(/%2C/g, ',')

        if (queryString.length > 0) {
            url = url + `?${queryString}`
        }

        return url
    }

    const search = async (keyword, categories, page, organizationId) => {
        page = page || {}
        let url = `${config.searchUrl}/api/SearchProduct`
        const hasKeyword = keyword != null && String(keyword).trim().length > 0
        const hasOrganizationId = organizationId != null && String(organizationId).trim().length > 0
        const body = {
            "categories": []
        }
        const parsedFilters = parseCategoryFilters(categories)

        const queryParams = new URLSearchParams()
        if (hasKeyword) {
            if (config.useQueryKeyword === true) {
                queryParams.set('query', keyword)
            } else {
                url = `${url}/${keyword}`
            }
        }

        const sort = parseSort(page.sort)

        if (sort != null) {
            queryParams.set('sort', sort)
        }

        addPaging(queryParams, page)
        url = addQueryString(url, queryParams)

        if (parsedFilters.categoryIds.length > 0) {
            // The search engine works with category names
            // so we need to get them
            body.categories = await Promise.all(parsedFilters.categoryIds.map((catId) => {
                return getCategoryName(catId)
            }))
        }

        Object.keys(parsedFilters.dynamicFilters).forEach((key) => {
            body[key] = parsedFilters.dynamicFilters[key]
        })

        if (hasOrganizationId) {
            body.organizationId = organizationId
        }

        const resp = await axios.post(url, body)

        console.log('Search response:')
        console.log(resp.data)

        return toSearchResult(resp)
    }

    const searchCatalog = async (keyword, page) => {
        let url = `${config.searchUrl}/api/SearchCatalog`
        const queryParams = new URLSearchParams()

        if (config.useQueryKeyword === true) {
            queryParams.set('query', keyword)
        } else {
            url = `${url}/${keyword}`
        }

        addPaging(queryParams, page)
        url = addQueryString(url, queryParams)

        const resp = await axios.post(url, {})
        return toSearchResult(resp)
    }

    const buildOrganizationSearchBody = (filters) => {
        filters = filters || {}

        return {
            categories: Array.isArray(filters.categories) ? filters.categories : [],
            countries: Array.isArray(filters.countries) ? filters.countries : [],
            complianceLevels: Array.isArray(filters.complianceLevels) ? filters.complianceLevels : []
        }
    }

    const searchOrganizations = async (filters, page, considerAllOrgs, keyword) => {
        page = page || {}
        considerAllOrgs = considerAllOrgs === true

        let url = `${config.searchUrl}/api/searchOrganizations`
        const queryParams = new URLSearchParams()
        const body = buildOrganizationSearchBody(filters)
        const hasKeyword = keyword != null && String(keyword).trim().length > 0

        if (hasKeyword) {
            if (config.useQueryKeyword === true) {
                queryParams.set('query', keyword)
            } else {
                url = `${url}/${encodeURIComponent(keyword)}`
            }
        }

        addPaging(queryParams, page)
        queryParams.set('considerAllOrgs', String(considerAllOrgs))
        url = addQueryString(url, queryParams)

        const resp = await axios.post(url, body)
        return toSearchResult(resp)
    }

    return {
        search: search,
        searchCatalog: searchCatalog,
        searchOrganizations: searchOrganizations
    }
})();

exports.searchEngine = searchEngine
