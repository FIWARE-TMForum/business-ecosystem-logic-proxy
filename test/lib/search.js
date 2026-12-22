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

const nock = require('nock')
const proxyquire = require('proxyquire')
const testUtils = require('../utils');

describe('Search client', () => {

    const catalogUrl = 'http://catalog'
    const searchUrl = 'http://search.com'
    const config = testUtils.getDefaultConfig();
    config.searchUrl =  searchUrl

    const searchClient = (axios) => {
        return proxyquire('../../lib/search', {
            'axios': axios,
            '../config': config,
            './utils': {
                getAPIURL: function(a, b, c, path) {
                    return catalogUrl + path
                }
            }
        }).searchEngine;
    }

    const testSearch = (keyword, categories, expPath, expBody, done) => {
        let receivedBody;

        nock(searchUrl, {
        }).post(expPath, (body) => {
            receivedBody = body;
            return true;
        }).reply(200, JSON.stringify([{
            id: 'testid'
        }]));

        const client = searchClient({})
        client.search(keyword, categories, {}).then(({ hits: ids }) => {
            expect(ids).toEqual([{
                id: 'testid'
            }])
            expect(receivedBody).toEqual(expBody)
            done()
        })
    }

    it('should search if a keyword is provided', (done) => {
        testSearch('test', null, '/api/SearchProduct/test', {
            categories: []
        }, done)
    })

    it('should search if categories are provided', (done) => {
        nock(catalogUrl, {
        }).get(`${config.endpoints.catalog.apiPath}/category/1`, () => {
            return true;
        }).reply(200, JSON.stringify({
            name: 'cat1'
        }));

        nock(catalogUrl, {
        }).get(`${config.endpoints.catalog.apiPath}/category/2`, () => {
            return true;
        }).reply(200, JSON.stringify({
            name: 'cat2'
        }));

        testSearch('test', '1,2', '/api/SearchProduct/test', {
            categories: ['cat1', 'cat2']
        }, done)
    })

    it('should search without keyword when only filters are provided', (done) => {
        testSearch(null, 'compliance_profile::B,compliance_profile::P', '/api/SearchProduct', {
            categories: [],
            compliance_profile: ['B', 'P']
        }, done)
    })

    it('should include dynamic filters and category names in request body', (done) => {
        nock(catalogUrl, {
        }).get(`${config.endpoints.catalog.apiPath}/category/1`, () => {
            return true;
        }).reply(200, JSON.stringify({
            name: 'cat1'
        }));

        nock(catalogUrl, {
        }).get(`${config.endpoints.catalog.apiPath}/category/2`, () => {
            return true;
        }).reply(200, JSON.stringify({
            name: 'cat2'
        }));

        testSearch(
            'test',
            '1,compliance_profile::B,2,compliance_profile::P,procurementType::Ready to Buy',
            '/api/SearchProduct/test',
            {
                categories: ['cat1', 'cat2'],
                compliance_profile: ['B', 'P'],
                procurementType: ['Ready to Buy']
            },
            done
        )
    })

    it('should include organizationId in product search request body when provided', (done) => {
        let axios = jasmine.createSpy()
        axios.and.returnValue(Promise.resolve({
            data: []
        }))

        const client = searchClient({
            post: axios
        })

        client.search('testkey', '', {}, 'urn:ngsi-ld:organization:provider').then(({ hits: ids }) => {
            expect(ids).toEqual([])

            expect(axios).toHaveBeenCalledWith('http://search.com/api/SearchProduct/testkey', {
                categories: [],
                organizationId: 'urn:ngsi-ld:organization:provider'
            })
            done()
        })
    })

    it('should search products by organizationId without keyword when provided', (done) => {
        let axios = jasmine.createSpy()
        axios.and.returnValue(Promise.resolve({
            data: []
        }))

        const client = searchClient({
            post: axios
        })

        client.search(null, '', {}, 'urn:ngsi-ld:organization:provider').then(({ hits: ids }) => {
            expect(ids).toEqual([])

            expect(axios).toHaveBeenCalledWith('http://search.com/api/SearchProduct', {
                categories: [],
                organizationId: 'urn:ngsi-ld:organization:provider'
            })
            done()
        })
    })

    it('should search if keyword and paging is provided', (done) => {
        let axios = jasmine.createSpy()
        axios.and.returnValue(Promise.resolve({
            data: []
        }))

        const client = searchClient({
            post: axios
        })

        client.search('test', '', {offset: 10, pageSize: 10}).then(({ hits: ids }) => {
            expect(ids).toEqual([])

            let url = 'http://search.com/api/SearchProduct/test?page=1&size=10'
            expect(axios).toHaveBeenCalledWith(url, {
                categories: []
            })
            done()
        })
    })

    it('should search without keyword if paging is provided', (done) => {
        let axios = jasmine.createSpy()
        axios.and.returnValue(Promise.resolve({
            data: []
        }))

        const client = searchClient({
            post: axios
        })

        client.search(null, '', {offset: 20, pageSize: 10}).then(({ hits: ids }) => {
            expect(ids).toEqual([])

            let url = 'http://search.com/api/SearchProduct?page=2&size=10'
            expect(axios).toHaveBeenCalledWith(url, {
                categories: []
            })
            done()
        })
    })

    it('should search using name sort if provided', (done) => {
        let axios = jasmine.createSpy()
        axios.and.returnValue(Promise.resolve({
            data: []
        }))

        const client = searchClient({
            post: axios
        })

        client.search('testkey', '', {offset: 6, pageSize: 6, sort: 'name'}).then(({ hits: ids }) => {
            expect(ids).toEqual([])

            let url = 'http://search.com/api/SearchProduct/testkey?sort=productOfferingName,asc&page=1&size=6'
            expect(axios).toHaveBeenCalledWith(url, {
                categories: []
            })
            done()
        })
    })

    it('should use the current search URL from config at request time', (done) => {
        let axios = jasmine.createSpy()
        axios.and.returnValue(Promise.resolve({
            data: []
        }))

        const client = searchClient({
            post: axios
        })

        config.searchUrl = 'http://updated-search.com'

        client.search('testkey', '', {}).then(({ hits: ids }) => {
            expect(ids).toEqual([])

            let url = 'http://updated-search.com/api/SearchProduct/testkey'
            expect(axios).toHaveBeenCalledWith(url, {
                categories: []
            })

            config.searchUrl = searchUrl
            done()
        })
    })

    it('should send keyword as a query parameter when configured', (done) => {
        let axios = jasmine.createSpy()
        axios.and.returnValue(Promise.resolve({
            data: []
        }))

        const client = searchClient({
            post: axios
        })

        config.useQueryKeyword = true

        client.search('testkey', '', {offset: 6, pageSize: 6, sort: 'name'}).then(({ hits: ids }) => {
            expect(ids).toEqual([])

            let url = 'http://search.com/api/SearchProduct?query=testkey&sort=productOfferingName,asc&page=1&size=6'
            expect(axios).toHaveBeenCalledWith(url, {
                categories: []
            })

            config.useQueryKeyword = false
            done()
        })
    })

    it('should search using ascending last update sort if provided', (done) => {
        let axios = jasmine.createSpy()
        axios.and.returnValue(Promise.resolve({
            data: []
        }))

        const client = searchClient({
            post: axios
        })

        client.search('testkey', '', {offset: 0, pageSize: 6, sort: 'lastUpdate'}).then(({ hits: ids }) => {
            expect(ids).toEqual([])

            let url = 'http://search.com/api/SearchProduct/testkey?sort=productOfferingLastUpdate,asc&page=0&size=6'
            expect(axios).toHaveBeenCalledWith(url, {
                categories: []
            })
            done()
        })
    })

    it('should search using descending last update sort if provided', (done) => {
        let axios = jasmine.createSpy()
        axios.and.returnValue(Promise.resolve({
            data: []
        }))

        const client = searchClient({
            post: axios
        })

        client.search('testkey', '', {offset: 0, pageSize: 6, sort: '-lastUpdate'}).then(({ hits: ids }) => {
            expect(ids).toEqual([])

            let url = 'http://search.com/api/SearchProduct/testkey?sort=productOfferingLastUpdate,desc&page=0&size=6'
            expect(axios).toHaveBeenCalledWith(url, {
                categories: []
            })
            done()
        })
    })

    it('should search catalogs using keyword and paging', (done) => {
        let axios = jasmine.createSpy()
        axios.and.returnValue(Promise.resolve({
            data: [{
                id: 'catalog-1'
            }]
        }))

        const client = searchClient({
            post: axios
        })

        client.searchCatalog('testkey', {offset: 12, pageSize: 6}).then(({ hits: ids }) => {
            expect(ids).toEqual([{
                id: 'catalog-1'
            }])

            let url = 'http://search.com/api/SearchCatalog/testkey?page=2&size=6'
            expect(axios).toHaveBeenCalledWith(url, {})
            done()
        })
    })

    it('should map non-array catalog search responses to an empty result', (done) => {
        let axios = jasmine.createSpy()
        axios.and.returnValue(Promise.resolve({
            data: {}
        }))

        const client = searchClient({
            post: axios
        })

        client.searchCatalog('testkey', {}).then(({ hits: ids }) => {
            expect(ids).toEqual([])

            let url = 'http://search.com/api/SearchCatalog/testkey'
            expect(axios).toHaveBeenCalledWith(url, {})
            done()
        })
    })

    it('should send catalog keyword as a query parameter when configured', (done) => {
        let axios = jasmine.createSpy()
        axios.and.returnValue(Promise.resolve({
            data: []
        }))

        const client = searchClient({
            post: axios
        })

        config.useQueryKeyword = true

        client.searchCatalog('testkey', {offset: 12, pageSize: 6}).then(({ hits: ids }) => {
            expect(ids).toEqual([])

            let url = 'http://search.com/api/SearchCatalog?query=testkey&page=2&size=6'
            expect(axios).toHaveBeenCalledWith(url, {})

            config.useQueryKeyword = false
            done()
        })
    })

    it('should search organizations with published offerings by default', (done) => {
        let axios = jasmine.createSpy()
        axios.and.returnValue(Promise.resolve({
            data: [{
                id: 'org-1'
            }]
        }))

        const client = searchClient({
            post: axios
        })

        client.searchOrganizations({
            categories: ['IaaS'],
            countries: ['ES'],
            complianceLevels: ['Baseline']
        }, {offset: 12, pageSize: 6}).then(({ hits: ids }) => {
            expect(ids).toEqual([{
                id: 'org-1'
            }])

            let url = 'http://search.com/api/searchOrganizations?page=2&size=6&considerAllOrgs=false'
            expect(axios).toHaveBeenCalledWith(url, {
                categories: ['IaaS'],
                countries: ['ES'],
                complianceLevels: ['Baseline']
            })
            done()
        })
    })

    it('should search all indexed organizations when requested', (done) => {
        let axios = jasmine.createSpy()
        axios.and.returnValue(Promise.resolve({
            data: []
        }))

        const client = searchClient({
            post: axios
        })

        client.searchOrganizations({}, {}, true).then(({ hits: ids }) => {
            expect(ids).toEqual([])

            let url = 'http://search.com/api/searchOrganizations?considerAllOrgs=true'
            expect(axios).toHaveBeenCalledWith(url, {
                categories: [],
                countries: [],
                complianceLevels: []
            })
            done()
        })
    })

    it('should search organizations using a keyword path when provided', (done) => {
        let axios = jasmine.createSpy()
        axios.and.returnValue(Promise.resolve({
            data: []
        }))

        const client = searchClient({
            post: axios
        })

        client.searchOrganizations(null, {offset: 12, pageSize: 6}, false, 'testkey').then(({ hits: ids }) => {
            expect(ids).toEqual([])

            let url = 'http://search.com/api/searchOrganizations/testkey?page=2&size=6&considerAllOrgs=false'
            expect(axios).toHaveBeenCalledWith(url, {
                categories: [],
                countries: [],
                complianceLevels: []
            })
            done()
        })
    })

    it('should send organization keyword as a query parameter when configured', (done) => {
        let axios = jasmine.createSpy()
        axios.and.returnValue(Promise.resolve({
            data: []
        }))

        const client = searchClient({
            post: axios
        })

        config.useQueryKeyword = true

        client.searchOrganizations(null, {offset: 12, pageSize: 6}, true, 'testkey').then(({ hits: ids }) => {
            expect(ids).toEqual([])

            let url = 'http://search.com/api/searchOrganizations?query=testkey&page=2&size=6&considerAllOrgs=true'
            expect(axios).toHaveBeenCalledWith(url, {
                categories: [],
                countries: [],
                complianceLevels: []
            })

            config.useQueryKeyword = false
            done()
        })
    })

    it('should map non-array organization search responses to an empty result', (done) => {
        let axios = jasmine.createSpy()
        axios.and.returnValue(Promise.resolve({
            data: {}
        }))

        const client = searchClient({
            post: axios
        })

        client.searchOrganizations(null, {}).then(({ hits: ids }) => {
            expect(ids).toEqual([])

            let url = 'http://search.com/api/searchOrganizations?considerAllOrgs=false'
            expect(axios).toHaveBeenCalledWith(url, {
                categories: [],
                countries: [],
                complianceLevels: []
            })
            done()
        })
    })

    const testTotal = (method, args, expPath, headers, expTotal, done) => {
        nock(searchUrl).post(expPath).reply(200, JSON.stringify([{ id: 'testid' }]), headers)

        searchClient({})[method](...args).then((result) => {
            expect(result.hits).toEqual([{ id: 'testid' }])
            expect(result.total).toEqual(expTotal)
            done()
        })
    }

    it('should return the product search total sent by the engine', (done) => {
        testTotal('search', ['test', null, {}], '/api/SearchProduct/test', { 'X-Total-Count': '37' }, 37, done)
    })

    it('should return the catalog search total sent by the engine', (done) => {
        testTotal('searchCatalog', ['test', {}], '/api/SearchCatalog/test', { 'X-Total-Count': '5' }, 5, done)
    })

    it('should return the organization search total sent by the engine', (done) => {
        testTotal('searchOrganizations', [null, {}], '/api/searchOrganizations?considerAllOrgs=false', { 'X-Total-Count': '0' }, 0, done)
    })

    it('should not return a total when the engine does not send one', (done) => {
        testTotal('searchOrganizations', [null, {}], '/api/searchOrganizations?considerAllOrgs=false', {}, undefined, done)
    })

    it('should ignore an invalid engine total', (done) => {
        testTotal('search', ['test', null, {}], '/api/SearchProduct/test', { 'X-Total-Count': 'many' }, undefined, done)
    })
})
