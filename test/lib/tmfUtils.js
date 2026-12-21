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

const proxyquire = require('proxyquire');
const testUtils = require('../utils');

describe('TMF Utils', function() {
    const config = testUtils.getDefaultConfig();

    const getTmfUtils = function(utils) {
        return proxyquire('../../lib/tmfUtils', {
            './../config': config,
            './utils': utils || {}
        });
    };

    const getPartyHref = function(protocol, hostname, userName) {
        return (
            protocol +
            '://' +
            hostname +
            ':' +
            config.port +
            '/' +
            config.endpoints.party.path +
            '/individual/' +
            userName
        );
    };

    describe('Is Owner', function() {
        const testIsOwner = function(req, info, expected) {
            var tmfUtils = getTmfUtils();

            var result = tmfUtils.isOwner(req, info);
            expect(result).toBe(expected);
        };

        it('should return true when the user is owner of the given resource', function() {
            const userName = 'test';

            const req = {
                secure: false,
                hostname: 'belp.fiware.org',
                user: {
                    roles: [],
                    partyId: userName
                }
            };

            const info = {
                relatedParty: [
                    {
                        role: 'Seller',
                        id: userName,
                        href: getPartyHref('http', req.hostname, userName)
                    }
                ]
            };

            testIsOwner(req, info, true);
        });

        it('should return false when the user is not owner of the resource', function() {
            const userName = 'user';

            const req = {
                secure: false,
                hostname: 'belp.fiware.org',
                user: {
                    roles: [],
                    partyId: 'another_user'
                }
            };

            const info = {
                relatedParty: [
                    {
                        role: 'Seller',
                        id: userName,
                        href: getPartyHref('http', req.hostname, userName)
                    }
                ]
            };

            testIsOwner(req, info, false);
        });

        it('should return false when the resource does not contain related party field', function() {
            const req = {
                secure: false,
                hostname: 'belp.fiware.org',
                user: {
                    roles: [],
                    partyId: 'test'
                }
            };

            const info = {};
            testIsOwner(req, info, false);
        });
    });

    describe('Filter Related Party Fields', function() {
        const testFilterRelatedPartyFields = function(user, query, expectedErr, newQueryParams, done) {
            const buildQueryString = function(query) {
                const queryArray = [];

                for (let key in query) {
                    queryArray.push(key + '=' + query[key]);
                }

                return queryArray.join('&');
            };

            let originalApiUrl = '/example/api/path';
            const queryIncluded = query && Object.keys(query).length > 0;

            if (queryIncluded) {
                originalApiUrl += '?' + buildQueryString(query);
            }

            const tmfUtils = getTmfUtils();
            const req = {
                apiUrl: originalApiUrl,
                query: query,
                user: user
            };

            tmfUtils.filterRelatedPartyFields(req, function(err) {
                expect(err).toEqual(expectedErr);

                if (!err) {
                    const newQueryParamsExpected = newQueryParams && Object.keys(newQueryParams).length > 0;
                    let expectedApiUrl = originalApiUrl;

                    if (newQueryParamsExpected) {
                        const separator = queryIncluded ? '&' : '?';
                        expectedApiUrl = originalApiUrl + separator + buildQueryString(newQueryParams);
                    }

                    expect(req.apiUrl).toBe(expectedApiUrl);
                }

                done();
            });
        };

        it('should call callback with error when Related Party field includes href', function(done) {
            const user = {
                partyId: 'fiware'
            };

            const query = {
                'relatedParty.href': 'http://fiware.org/user/fiware'
            };

            const err = {
                status: 403,
                message: 'You are not allowed to filter items using these filters'
            };

            testFilterRelatedPartyFields(user, query, err, null, done);
        });

        it('should call callback with error when Related Party field includes role', function(done) {
            const user = {
                partyId: 'fiware'
            };

            const query = {
                'relatedParty.role': 'Customer'
            };

            const err = {
                status: 403,
                message: 'You are not allowed to filter items using these filters'
            };

            testFilterRelatedPartyFields(user, query, err, null, done);
        });

        it('should call callback with error when asking for items from another user', function(done) {
            const user = {
                partyId: 'fiware'
            };

            const query = {
                'relatedParty.id': user.partyId + 'a'
            };

            const err = {
                status: 403,
                message: 'You are not authorized to retrieve the entities made by the user ' + query['relatedParty.id']
            };

            testFilterRelatedPartyFields(user, query, err, null, done);
        });

        it('should call callback without error when asking for their own items', function(done) {
            const user = {
                partyId: 'fiware'
            };

            const query = {
                'relatedParty.id': user.partyId
            };

            testFilterRelatedPartyFields(user, query, null, null, done);
        });

        it('should include party id when not included in the original request', function(done) {
            const user = {
                partyId: 'fiware'
            };

            const newQueryParams = {
                'relatedParty.id': user.partyId
            };

            testFilterRelatedPartyFields(user, {}, null, newQueryParams, done);
        });

        it('should include party id when not included in the original request and extra query params', function(done) {
            const user = {
                partyId: 'fiware'
            };

            const query = {
                state: 'failed'
            };

            const newQueryParams = {
                'relatedParty.id': user.partyId
            };

            testFilterRelatedPartyFields(user, query, null, newQueryParams, done);
        });
    });

    describe('Ensure Related Party Field', function() {
        const testEnsureRelatedParty = function(originalApiUrl, query, expectedApiUrl) {
            const req = {
                apiUrl: originalApiUrl,
                query: query
            };

            const tmfUtils = getTmfUtils();
            const callback = jasmine.createSpy();

            tmfUtils.ensureRelatedPartyIncluded(req, callback);

            expect(callback).toHaveBeenCalledWith(null);
            expect(req.apiUrl).toBe(expectedApiUrl);
        };

        const urlNotModified = function(originalApiUrl, query) {
            testEnsureRelatedParty(originalApiUrl, query, originalApiUrl);
        };

        const urlNotModifiedFields = function(fields) {
            urlNotModified('/product?fields=' + fields, { fields: fields });
        };

        it('should not modify the API URL when query is not included', function() {
            urlNotModified('/product', {});
        });

        it('should not modify the API URL when query included but fields is not included', function() {
            const name = 'fiware';
            urlNotModified('/product?name=' + name, { name: name });
        });

        it('should not modify the API URL when fields include related party at the beginning', function() {
            const fields = 'relatedParty,name';
            urlNotModifiedFields(fields);
        });

        it('should not modify the API URL when fields include related party at the end', function() {
            const fields = 'relatedParty,name';
            urlNotModifiedFields(fields);
        });

        it('should not modify the API URL when fields include related party in the middle', function() {
            const fields = 'name,relatedParty,version';
            urlNotModifiedFields(fields);
        });

        it(
            'should modify the API URL when related party is not included in the fields query param ' +
                'and there are no more query params',
            function() {
                const fields = 'name';
                const originalApiUrl = '/product?fields=' + fields;
                const expectedApiUrl = originalApiUrl + ',relatedParty';

                testEnsureRelatedParty(originalApiUrl, { fields: fields }, expectedApiUrl);
            }
        );

        it(
            'should modify the API URL when related party is not included in the fields query param ' +
                'and there are more query params',
            function() {
                const version = '1';
                const fields = 'name';

                const urlPattern = '/product?fields=FIELDS&version=' + version;
                const originalApiUrl = urlPattern.replace('FIELDS', fields);
                const expectedApiUrl = urlPattern.replace('FIELDS', fields + ',relatedParty');

                testEnsureRelatedParty(originalApiUrl, { fields: fields, version: version }, expectedApiUrl);
            }
        );
    });

    describe('Has Party Role', function() {
        it('should return false when related Party is empty', function() {
            const tmfUtils = getTmfUtils();
            const result = tmfUtils.hasPartyRole(
                { hostname: 'belp.fiware.org', secure: false, user: { partyId: 'fiware' } },
                [],
                'seller'
            );
            expect(result).toBe(false);
        });

        it('should return true when related Party contains one element and user and role matches', function() {
            const tmfUtils = getTmfUtils();
            const role = 'seller';
            const userName = 'fiware';

            const req = {
                secure: false,
                hostname: 'belp.fiware.org',
                user: {
                    partyId: userName
                }
            };

            const relatedParties = [
                {
                    role: role,
                    id: userName,
                    href: getPartyHref('http', req.hostname, userName)
                }
            ];

            const result = tmfUtils.hasPartyRole(req, relatedParties, role);
            expect(result).toBe(true);
        });

        it('should return true when related Party contains one element and user and role (ignore case) matches', function() {
            const tmfUtils = getTmfUtils();
            const role = 'seller';
            const userName = 'fiware';

            const req = {
                secure: false,
                hostname: 'belp.fiware.org',
                user: {
                    partyId: userName
                }
            };

            const relatedParties = [
                {
                    role: role.toUpperCase(),
                    id: userName,
                    href: getPartyHref('http', req.hostname, userName)
                }
            ];

            const result = tmfUtils.hasPartyRole(req, relatedParties, role.toLowerCase());
            expect(result).toBe(true);
        });

        it('should return false when related Party contains one element and user matches but role does not', function() {
            const tmfUtils = getTmfUtils();
            const role = 'seller';
            const userName = 'fiware';

            const req = {
                secure: false,
                hostname: 'belp.fiware.org',
                user: {
                    partyId: userName
                }
            };

            const relatedParties = [
                {
                    role: role,
                    id: userName,
                    href: getPartyHref('http', req.hostname, userName)
                }
            ];

            const result = tmfUtils.hasPartyRole(req, relatedParties, role + 'a');
            expect(result).toBe(false);
        });

        it('should return false when related Party contains one element and role matches but user does not', function() {
            const tmfUtils = getTmfUtils();
            const role = 'seller';
            const userName = 'fiware';

            const req = {
                secure: false,
                hostname: 'belp.fiware.org',
                user: {
                    partyId: userName + 'a'
                }
            };

            const relatedParties = [
                {
                    role: role,
                    id: userName,
                    href: getPartyHref('http', req.hostname, userName)
                }
            ];

            const result = tmfUtils.hasPartyRole(req, relatedParties, role);
            expect(result).toBe(false);
        });

        it('should return true when related Party contains two element and one matches', function() {
            const tmfUtils = getTmfUtils();
            const role = 'seller';
            const userName = 'fiware';

            const req = {
                secure: false,
                hostname: 'belp.fiware.org',
                user: {
                    partyId: userName
                }
            };

            const relatedParties = [
                {
                    role: role,
                    id: userName,
                    href: getPartyHref('http', req.hostname, userName)
                },
                {
                    role: role + 'a',
                    id: userName + 'a',
                    href: getPartyHref('http', req.hostname, userName + 'a')
                }
            ];

            const result = tmfUtils.hasPartyRole(req, relatedParties, role);
            expect(result).toBe(true);
        });

        it('should return false when related Party contains two element and none matches', function() {
            const tmfUtils = getTmfUtils();
            const role = 'seller';
            const userName = 'fiware';

            const req = {
                secure: false,
                hostname: 'belp.fiware.org',
                user: {
                    partyId: userName
                }
            };

            const relatedParties = [
                {
                    role: role + 'b',
                    id: userName + 'b',
                    href: getPartyHref('http', req.hostname, userName + 'b')
                },
                {
                    role: role + 'a',
                    id: userName + 'a',
                    href: getPartyHref('http', req.hostname, userName + 'a')
                }
            ];

            const result = tmfUtils.hasPartyRole(req, relatedParties, role);
            expect(result).toBe(false);
        });

        it('should return false when party has missing role property without crashing', function() {
            const tmfUtils = getTmfUtils();
            const role = 'seller';
            const userName = 'fiware';

            const req = {
                secure: false,
                hostname: 'belp.fiware.org',
                user: {
                    partyId: userName
                }
            };

            const relatedParties = [
                {
                    id: userName,
                    href: getPartyHref('http', req.hostname, userName)
                    // missing role property
                }
            ];

            const result = tmfUtils.hasPartyRole(req, relatedParties, role);
            expect(result).toBe(false);
        });

        it('should return false when party has missing id property without crashing', function() {
            const tmfUtils = getTmfUtils();
            const role = 'seller';
            const userName = 'fiware';

            const req = {
                secure: false,
                hostname: 'belp.fiware.org',
                user: {
                    partyId: userName
                }
            };

            const relatedParties = [
                {
                    role: role,
                    href: getPartyHref('http', req.hostname, userName)
                    // missing id property
                }
            ];

            const result = tmfUtils.hasPartyRole(req, relatedParties, role);
            expect(result).toBe(false);
        });

        it('should return false when party has null role without crashing', function() {
            const tmfUtils = getTmfUtils();
            const role = 'seller';
            const userName = 'fiware';

            const req = {
                secure: false,
                hostname: 'belp.fiware.org',
                user: {
                    partyId: userName
                }
            };

            const relatedParties = [
                {
                    role: null,
                    id: userName,
                    href: getPartyHref('http', req.hostname, userName)
                }
            ];

            const result = tmfUtils.hasPartyRole(req, relatedParties, role);
            expect(result).toBe(false);
        });
    });

    describe('Has Organization Country', function() {
        it('should return true when the organization has a country with a value', function() {
            const tmfUtils = getTmfUtils();
            const organization = {
                partyCharacteristic: [{ name: ' Country ', value: 'BE' }]
            };

            expect(tmfUtils.hasOrganizationCountry(organization)).toBe(true);
        });

        it('should return false when the country value is empty', function() {
            const tmfUtils = getTmfUtils();
            const organization = {
                partyCharacteristic: [{ name: 'country', value: '  ' }]
            };

            expect(tmfUtils.hasOrganizationCountry(organization)).toBe(false);
        });

        it('should return false when the country value is null', function() {
            const tmfUtils = getTmfUtils();
            const organization = {
                partyCharacteristic: [{ name: 'country', value: null }]
            };

            expect(tmfUtils.hasOrganizationCountry(organization)).toBe(false);
        });

        it('should return false when party characteristics are missing', function() {
            const tmfUtils = getTmfUtils();

            expect(tmfUtils.hasOrganizationCountry({})).toBe(false);
        });
    });

    describe('Get Party Individuals Collection URL', function() {
        const testGetIndividualsCollectionURL = function(req, user) {
            const utils = jasmine.createSpyObj('utils', ['getAPIURL']);

            const tmfUtils = getTmfUtils(utils);
            tmfUtils.getIndividualURL(req);

            let expectedPath = '/' + config.endpoints.party.path + '/individual/';

            if (user) {
                expectedPath += user;
            }

            expect(utils.getAPIURL).toHaveBeenCalledWith(req.secure, req.hostname, config.port, expectedPath);
        };

        it('should call utils with http', function() {
            const req = {
                secure: false,
                hostname: 'belp.fiware.org'
            };

            testGetIndividualsCollectionURL(req);
        });

        it('should call utils with https', function() {
            config.proxy.secured = true;
            const req = {
                secure: true,
                hostname: 'belp.fiware.org'
            };

            testGetIndividualsCollectionURL(req);
        });

        it('should call utils with http and without proxy', function() {
            config.proxy.enabled = false;

            const req = {
                secure: false,
                hostname: 'anotherHost.com'
            };

            testGetIndividualsCollectionURL(req);
        });

        it('should call utils with https and without proxy', function() {
            config.proxy.enabled = false;

            const req = {
                secure: true,
                hostname: 'anotherHost.com'
            };

            testGetIndividualsCollectionURL(req);
        });
    });

    describe('Method: haveSameStatus', function() {

        it('should return true if all elements inside the array have the specified status', function(){
            const tmfUtils = getTmfUtils();
            const array=[]
            for(let i=0; i<5; i++){
                array.push({name: `n${i}`, lifecycleStatus: 'Launched'})
            }
            expect(array.length).toBe(5)
            result = tmfUtils.haveSameStatus('launched', array)
            expect(result).toBe(true)
        })

        it('should return false if all elements inside the array have different status', function(){
            const tmfUtils = getTmfUtils();
            const array=[]
            for(let i=0; i<5; i++){
                array.push({name: `n${i}`, lifecycleStatus: 'Launched'})
            }
            array.push({name: 'error', lifecycleStatus: 'Launche'})
            expect(array.length).toBe(6)
            result = tmfUtils.haveSameStatus('launched', array)
            expect(result).toBe(false)
        })

    })

    describe('Method: isValidStatusTransition', function() {
        it('should allow an active draft to be archived directly', function() {
            const tmfUtils = getTmfUtils();

            expect(tmfUtils.isValidStatusTransition('Active', 'Obsolete')).toBe(true);
            expect(tmfUtils.isValidStatusTransition('Active', 'Retired')).toBe(false);
        });

        it('should allow the second-to-last lifecycle status to move one step backward', function() {
            const tmfUtils = getTmfUtils();

            expect(tmfUtils.isValidStatusTransition('Retired', 'Launched')).toBe(true);
        });

        it('should reject other backward transitions', function() {
            const tmfUtils = getTmfUtils();

            expect(tmfUtils.isValidStatusTransition('Obsolete', 'Retired')).toBe(false);
            expect(tmfUtils.isValidStatusTransition('Launched', 'Active')).toBe(false);
        });
    });

    describe('Method: refsToQuery', function(){
        it('should parse an array of refs to query structure string', function(){
            const tmfUtils = getTmfUtils();
            const array=[]
            for(let i=0; i<5; i++){
                array.push({id: `n${i}`, lifecycleStatus: 'Launched'})
            }
            expect(array.length).toBe(5)
            result = tmfUtils.refsToQuery(array)
            expect(result).toBe('n0,n1,n2,n3,n4')

        })
    })

    describe('Methods: validateField', function(){
        it('should return null if the name is correctly set', function(){
            const tmfUtils = getTmfUtils();
            const name = 'correctName'
            const result = tmfUtils.validateNameField(name, 'product')
            expect(result).toBe(null)

        })

        it('should return an error 422 if the name is empty', function(){
            const tmfUtils = getTmfUtils();
            const name = ''
            const result = tmfUtils.validateNameField(name, 'product')
            expect(result).toBe('product name is empty')

        })

        it('should return an error 422 if the name is over 100 characters', function(){
            const tmfUtils = getTmfUtils();
            const name = 'a'.repeat(101)
            const result = tmfUtils.validateNameField(name, 'product')
            expect(result).toBe('product name is too long, it must be less than 100 characters')

        })

        it('should return an error 422 if the name is not a string', function(){
            const tmfUtils = getTmfUtils();
            const name = 7
            const result = tmfUtils.validateNameField(name, 'product')
            expect(result).toBe('product name must be a string')

        })
    })

    describe('Methods: validateCharacteristics', function(){
        it('should return true if all characteristics have unique names', function(){
            const tmfUtils = getTmfUtils();
            const chars = [
                { name: 'Color', value: 'Red' },
                { name: 'Size', value: 'Large' },
                { name: 'Weight', value: '10kg' }
            ]
            const result = tmfUtils.validateCharacteristics(chars)
            expect(result).toBe(true)
        })

        it('should return false if there are duplicate characteristic names', function(){
            const tmfUtils = getTmfUtils();
            const chars = [
                { name: 'Color', value: 'Red' },
                { name: 'Size', value: 'Large' },
                { name: 'Color', value: 'Blue' }
            ]
            const result = tmfUtils.validateCharacteristics(chars)
            expect(result).toBe(false)
        })

        it('should return false if there are duplicate characteristic ids', function(){
            const tmfUtils = getTmfUtils();
            const chars = [
                { id: 'characteristic-1', name: 'Color', value: 'Red' },
                { id: 'characteristic-1', name: 'Size', value: 'Large' }
            ]
            const result = tmfUtils.validateCharacteristics(chars)
            expect(result).toBe(false)
        })

        it('should return true for an empty array', function(){
            const tmfUtils = getTmfUtils();
            const chars = []
            const result = tmfUtils.validateCharacteristics(chars)
            expect(result).toBe(true)
        })

        it('should return true for a single characteristic', function(){
            const tmfUtils = getTmfUtils();
            const chars = [
                { name: 'Color', value: 'Red' }
            ]
            const result = tmfUtils.validateCharacteristics(chars)
            expect(result).toBe(true)
        })

        it('should return false when first duplicate appears', function(){
            const tmfUtils = getTmfUtils();
            const chars = [
                { name: 'Color', value: 'Red' },
                { name: 'Color', value: 'Blue' },
                { name: 'Size', value: 'Large' }
            ]
            const result = tmfUtils.validateCharacteristics(chars)
            expect(result).toBe(false)
        })

        it('should return true when characteristic has valid range (valueFrom < valueTo)', function(){
            const tmfUtils = getTmfUtils();
            const chars = [
                {
                    name: 'Temperature',
                    productSpecCharacteristicValue: [
                        { valueFrom: 10, valueTo: 50 }
                    ]
                }
            ]
            const result = tmfUtils.validateCharacteristics(chars)
            expect(result).toBe(true)
        })

        it('should return false when valueFrom >= valueTo', function(){
            const tmfUtils = getTmfUtils();
            const chars = [
                {
                    name: 'Temperature',
                    productSpecCharacteristicValue: [
                        { valueFrom: 50, valueTo: 10 }
                    ]
                }
            ]
            const result = tmfUtils.validateCharacteristics(chars)
            expect(result).toBe(false)
        })

        it('should return false when valueFrom equals valueTo', function(){
            const tmfUtils = getTmfUtils();
            const chars = [
                {
                    name: 'Temperature',
                    productSpecCharacteristicValue: [
                        { valueFrom: 25, valueTo: 25 }
                    ]
                }
            ]
            const result = tmfUtils.validateCharacteristics(chars)
            expect(result).toBe(false)
        })

        it('should return false when multiple values exist with range defined', function(){
            const tmfUtils = getTmfUtils();
            const chars = [
                {
                    name: 'Temperature',
                    productSpecCharacteristicValue: [
                        { valueFrom: 10, valueTo: 50 },
                        { value: 'Hot' }
                    ]
                }
            ]
            const result = tmfUtils.validateCharacteristics(chars)
            expect(result).toBe(false)
        })

        it('should return true when characteristic has no productSpecCharacteristicValue', function(){
            const tmfUtils = getTmfUtils();
            const chars = [
                { name: 'Color' },
                { name: 'Size' }
            ]
            const result = tmfUtils.validateCharacteristics(chars)
            expect(result).toBe(true)
        })

        it('should return true when characteristic has multiple discrete values without range', function(){
            const tmfUtils = getTmfUtils();
            const chars = [
                {
                    name: 'Color',
                    productSpecCharacteristicValue: [
                        { value: 'Red' },
                        { value: 'Blue' },
                        { value: 'Green' }
                    ]
                }
            ]
            const result = tmfUtils.validateCharacteristics(chars)
            expect(result).toBe(true)
        })

        it('should return false when a new product contains Compliance:VC', function(){
            const tmfUtils = getTmfUtils();
            const chars = [{
                name: '  compliance:Vc ',
                productSpecCharacteristicValue: [{ value: 'forged-token' }]
            }]

            const result = tmfUtils.validateCharacteristics(chars)
            expect(result).toBe(false)
        })

        it('should return true when an existing Compliance:VC is unchanged', function(){
            const tmfUtils = getTmfUtils();
            const credential = {
                id: 'compliance-characteristic',
                name: 'Compliance:VC',
                productSpecCharacteristicValue: [{ value: 'issued-token' }]
            }

            const result = tmfUtils.validateCharacteristics([credential], [credential])
            expect(result).toBe(true)
        })

        it('should return false when Compliance:VC is added, modified, or removed', function(){
            const tmfUtils = getTmfUtils();
            const credential = {
                id: 'compliance-characteristic',
                name: 'Compliance:VC',
                productSpecCharacteristicValue: [{ value: 'issued-token' }]
            }
            const modifiedCredential = {
                ...credential,
                productSpecCharacteristicValue: [{ value: 'forged-token' }]
            }

            expect(tmfUtils.validateCharacteristics([credential], [])).toBe(false)
            expect(tmfUtils.validateCharacteristics([modifiedCredential], [credential])).toBe(false)
            expect(tmfUtils.validateCharacteristics([], [credential])).toBe(false)
        })
    })
    
    describe('Methods: hasValidPhoneNumber', function(){
        it('should return true if telephone number is correct', function(){
            const tmfUtils = getTmfUtils();
            const tel = '+34630000000'
            const result = tmfUtils.isValidPhoneNumber(tel)
            expect(result).toBe(true)
        })

        it('should return false if telephone number is incorrect in length', function(){
            const tmfUtils = getTmfUtils();
            const tel = '+346300000001'
            const result = tmfUtils.isValidPhoneNumber(tel)
            expect(result).toBe(false)
        })

        it('should return false if telephone number is incorrect in format', function(){
            const tmfUtils = getTmfUtils();
            const tel = '+34-630000000'
            const result = tmfUtils.isValidPhoneNumber(tel)
            expect(result).toBe(false)
        })

        it('should return false if telephone is undefined', function(){
            const tmfUtils = getTmfUtils();
            const tel = undefined
            const result = tmfUtils.isValidPhoneNumber(tel)
            expect(result).toBe(false)
        })

    });

    describe('Methods: validateOfferingPrice', function(){

        it('should accept zero separately from positive prices for one-time components', function() {
            const tmfUtils = getTmfUtils();
            for (const value of [0, '0', '0.00']) {
                const price = { unit: 'EUR', value };
                expect(tmfUtils.isValidPrice(value, price.unit)).toBe(false);
                expect(tmfUtils.isFree({ isBundle: false, priceType: 'one time', price })).toBe(true);
            }
        });

        it('should reject plans, other price types and invalid free prices', function() {
            const tmfUtils = getTmfUtils();
            const component = { isBundle: false, priceType: 'one time', price: { unit: 'EUR', value: 0 } };
            expect(tmfUtils.isFree({ ...component, isBundle: true })).toBe(false);
            for (const priceType of ['recurring', 'recurring-prepaid', 'usage', 'discount', 'constraint']) {
                expect(tmfUtils.isFree({ ...component, priceType })).toBe(false);
            }
            for (const value of [null, false, '', '0e0', '0_0', '-0', -1, 0.01]) {
                expect(tmfUtils.isFree({ ...component, price: { unit: 'EUR', value } })).toBe(false);
            }
            expect(tmfUtils.isFree({ ...component, price: { unit: 'INVALID', value: 0 } })).toBe(false);
        });

        it('should return true if the price is a number and is correctly set following ISO 4217 standard', function(){
            const tmfUtils = getTmfUtils();
            const price = 4.99
            const unit = 'EUR'
            const result = tmfUtils.isValidPrice(price, unit)
            expect(result).toBe(true)

        })

        it('should return true if the price is a string and is correctly set following ISO 4217 standard', function(){
            const tmfUtils = getTmfUtils();
            const price = '4.99'
            const unit = 'EUR'
            const result = tmfUtils.isValidPrice(price, unit)
            expect(result).toBe(true)

        })

        it('should return false if the price is not a number or string', function(){
            const tmfUtils = getTmfUtils();
            const price = {}
            const unit = 'EUR'
            const result = tmfUtils.isValidPrice(price, unit)
            expect(result).toBe(false)

        })

        it('should return false if the price is not following ISO 4217 standard', function(){
            const tmfUtils = getTmfUtils();
            const price = 4.992
            const unit = 'EUR'
            const result = tmfUtils.isValidPrice(price, unit)
            expect(result).toBe(false)

        })

        it('should return false if the price is out of the interval', function(){
            const tmfUtils = getTmfUtils();
            const price = '1000000000000000'
            const unit = 'EUR'
            const result = tmfUtils.isValidPrice(price, unit)
            expect(result).toBe(false)

        })

        it('should return true if percentage is between 0 and 100', function(){
            const tmfUtils = getTmfUtils();
            const percentage = 50
            const result = tmfUtils.isValidPercentage(percentage)
            expect(result).toBe(true)

        })

        it('should return true if percentage is a string and is between 0 and 100', function(){
            const tmfUtils = getTmfUtils();
            const percentage = '50'
            const result = tmfUtils.isValidPercentage(percentage)
            expect(result).toBe(true)

        })

        it('should return false if percentage is not a number or string', function(){
            const tmfUtils = getTmfUtils();
            const percentage = null
            const result = tmfUtils.isValidPercentage(percentage)
            expect(result).toBe(false)

        })

        it('should return false if percentage is not between 0 and 100', function(){
            const tmfUtils = getTmfUtils();
            const percentage = 150
            const result = tmfUtils.isValidPercentage(percentage)
            expect(result).toBe(false)

        })

        it('should return true if amount is more or equal than 1', function(){
            const tmfUtils = getTmfUtils();
            const amount = 1
            const result = tmfUtils.isValidAmount(amount)
            expect(result).toBe(true)
        })

        it('should return true if amount is a valid string', function(){
            const tmfUtils = getTmfUtils();
            const amount = '1'
            const result = tmfUtils.isValidAmount(amount)
            expect(result).toBe(true)
        })

        it('should return false if amount is not a number or string', function(){
            const tmfUtils = getTmfUtils();
            const amount = {}
            const result = tmfUtils.isValidAmount(amount)
            expect(result).toBe(false)

        })

        it('should return false if amount is less than 1', function(){
            const tmfUtils = getTmfUtils();
            const amount = 0.99
            const result = tmfUtils.isValidAmount(amount)
            expect(result).toBe(false)

        })
    })

    describe('Attach related party', () => {
        const getOpTmfUtils = function(utils) {
            return proxyquire('../../lib/tmfUtils', {
                './../config': config,
                './utils': utils || {},
                './operator': {
                    operator: {
                        getOperatorId: () => {
                            return 'urn:organization:operatorId';
                        }
                    }
                },
                './party': {
                    partyClient: {
                        getOrganization: async () => {
                            return {
                                body: {
                                    externalReference: [{
                                        externalReferenceType: 'idm_id',
                                        name: 'VAT-ID2'
                                }]}
                            }
                        }
                    }
                }
            });
        };

        const testAttach = async (api, path, body, resp) => {
            const tmfUtils = getOpTmfUtils();

            const req = {
                apiUrl: path,
                headers: {},
                body: JSON.stringify(body),
                user: {
                    id: 'VAT-ID1',
                    partyId: 'urn:organization:partyId',
                }
            }
            await tmfUtils.attachRelatedParty(req, api);

            const newBody = JSON.parse(req.body);
            expect(newBody.relatedParty).toEqual(resp)

            return newBody;
        };

        const testAttachSupported = async (api, path, body) => {
            return testAttach(api, path, body, [{
                id: 'urn:organization:partyId',
                href: 'urn:organization:partyId',
                name: 'VAT-ID1',
                role: 'Seller',
                "@referredType": "Organization"
            }, {
                id: 'urn:organization:operatorId',
                href: 'urn:organization:operatorId',
                name: 'VAT-OP',
                role: 'SellerOperator',
                "@referredType": "Organization"
            }]);
        }

        const testAttachNotSupported = async (api, path, expectedSchema) => {
            const newBody = await testAttachSupported(api, path, {})

            expect(newBody['@schemaLocation']).toEqual(expectedSchema)
        }

        const testAttachSpec = async (api, path) => {
            await testAttachSupported(api, path, {
                relatedParty: [{
                    id: 'urn:organization:partyId',
                    role: 'Seller'
                }]
            })
        }

        it('should attach related party to a product spec', async () => {
            await testAttachSpec('catalog', '/productSpecification')
        });

        it('should attach related party to a catalog', async () => {
            await testAttachSupported('catalog', '/catalog', {
                relatedParty: []
            })
        });

        it('should attach related party to a product offering', async () => {
            await testAttachNotSupported('catalog', '/productOffering', 'https://mylocation.com/offering-schema.json')
        });

        it('should attach related party to a product offering with Buyer', async () => {
            await testAttach('catalog', '/productOffering', {
                relatedParty: [{
                    id: 'urn:organization:buyerId',
                    role: 'Buyer'
                }]
            }, [{
                id: 'urn:organization:buyerId',
                href: 'urn:organization:buyerId',
                name: 'VAT-ID2',
                role: 'Buyer',
                "@referredType": "Organization"
            }, {
                id: 'urn:organization:operatorId',
                href: 'urn:organization:operatorId',
                name: 'VAT-OP',
                role: 'BuyerOperator',
                "@referredType": "Organization"
            }, {
                id: 'urn:organization:partyId',
                href: 'urn:organization:partyId',
                name: 'VAT-ID1',
                role: 'Seller',
                "@referredType": "Organization"
            }, {
                id: 'urn:organization:operatorId',
                href: 'urn:organization:operatorId',
                name: 'VAT-OP',
                role: 'SellerOperator',
                "@referredType": "Organization"
            }])

        });

        it('should attach related party to a product offering price', async () => {
            await testAttachNotSupported('catalog', '/productOfferingPrice', 'https://mylocation.com/price-schema.json')
        });

        it('should attach related party to a category', async () => {
            const newBody = await testAttach('catalog', '/category', {}, [{
                id: 'urn:organization:operatorId',
                href: 'urn:organization:operatorId',
                name: 'VAT-OP',
                role: 'Seller',
                "@referredType": "Organization"
            }, {
                id: 'urn:organization:operatorId',
                href: 'urn:organization:operatorId',
                name: 'VAT-OP',
                role: 'SellerOperator',
                "@referredType": "Organization"
            }]);

            expect(newBody['@schemaLocation']).toEqual('https://mylocation.com/schema.json')
        });

        it('should attach operator seller related party to an operator catalog object', async () => {
            const tmfUtils = getOpTmfUtils();
            const entity = {};

            await tmfUtils.attachRelatedPartyObj('operatorCatalog', entity, {
                id: 'VAT-ID1',
                partyId: 'urn:organization:partyId'
            });

            expect(entity.relatedParty).toEqual([{
                id: 'urn:organization:operatorId',
                href: 'urn:organization:operatorId',
                name: 'VAT-OP',
                role: 'Seller',
                "@referredType": "Organization"
            }, {
                id: 'urn:organization:operatorId',
                href: 'urn:organization:operatorId',
                name: 'VAT-OP',
                role: 'SellerOperator',
                "@referredType": "Organization"
            }]);
            expect(entity['@schemaLocation']).not.toBeDefined()
        });

        it('should attach related party to an object with explicit current user', async () => {
            const tmfUtils = getOpTmfUtils();
            const entity = {};

            await tmfUtils.attachRelatedPartyObj('catalogCategory', entity, {
                id: 'VAT-ID1',
                partyId: 'urn:organization:partyId'
            });

            expect(entity.relatedParty).toEqual([{
                id: 'urn:organization:partyId',
                href: 'urn:organization:partyId',
                name: 'VAT-ID1',
                role: 'Seller',
                "@referredType": "Organization"
            }, {
                id: 'urn:organization:operatorId',
                href: 'urn:organization:operatorId',
                name: 'VAT-OP',
                role: 'SellerOperator',
                "@referredType": "Organization"
            }]);
            expect(entity['@schemaLocation']).toEqual('https://mylocation.com/offering-schema.json')
        });

        it('should attach an individual current user to a catalog category', async () => {
            const tmfUtils = getOpTmfUtils();
            const entity = {};

            await tmfUtils.attachRelatedPartyObj('catalogCategory', entity, {
                id: 'user-id',
                partyId: 'urn:individual:partyId'
            });

            expect(entity.relatedParty).toEqual([{
                id: 'urn:individual:partyId',
                href: 'urn:individual:partyId',
                name: 'user-id',
                role: 'Seller',
                "@referredType": "Individual"
            }, {
                id: 'urn:organization:operatorId',
                href: 'urn:organization:operatorId',
                name: 'VAT-OP',
                role: 'SellerOperator',
                "@referredType": "Organization"
            }]);
            expect(entity['@schemaLocation']).toEqual('https://mylocation.com/offering-schema.json')
        });

        it('should fail to attach related party to an object without current user', async () => {
            const tmfUtils = getOpTmfUtils();
            let error;

            try {
                await tmfUtils.attachRelatedPartyObj('catalogCategory', {})
            } catch (err) {
                error = err;
            }

            expect(error).toBeDefined();
            expect(error.message).toEqual('currentUser is required to attach relatedParty');
        });

        it('should attach related party to a service spec', async () => {
            await testAttachSpec('service', '/serviceSpecification')
        });

        it('should attach related party to a resource spec', async () => {
            await testAttachSpec('resource', '/resourceSpecification')
        });

        it('should attach related party to a product order', async () => {
            await testAttach('ordering', '/productOrder', {
                relatedParty: [{
                    id: 'urn:organization:partyId',
                    role: 'Seller'
                }, {
                    id: 'urn:organization:partyId2',
                    role: 'Buyer'
                }]
            }, [{
                id: 'urn:organization:partyId',
                href: 'urn:organization:partyId',
                name: 'VAT-ID1',
                role: 'Seller',
                "@referredType": "Organization"
            }, {
                id: 'urn:organization:operatorId',
                href: 'urn:organization:operatorId',
                name: 'VAT-OP',
                role: 'SellerOperator',
                "@referredType": "Organization"
            }, {
                id: 'urn:organization:partyId2',
                href: 'urn:organization:partyId2',
                name: 'VAT-ID2',
                role: 'Buyer',
                "@referredType": "Organization"
            }, {
                id: 'urn:organization:operatorId',
                href: 'urn:organization:operatorId',
                name: 'VAT-OP',
                role: 'BuyerOperator',
                "@referredType": "Organization"
            }]);
        });

        it('should attach related party to a billing account', async () => {
            await testAttachSpec('account', '/billingAccount')
        });

        it('should attach related party to a usage spec', async () => {
            await testAttachSpec('usage', '/usageSpecification')
        });
    })

    describe('Is Active', function() {
        it('should return true for Active elements regardless of the case', function() {
            const tmfUtils = getTmfUtils();
            expect(tmfUtils.isActive({ lifecycleStatus: 'Active' })).toBe(true);
            expect(tmfUtils.isActive({ lifecycleStatus: 'active' })).toBe(true);
        });

        it('should return false for non Active or invalid elements', function() {
            const tmfUtils = getTmfUtils();
            ['Launched', 'Retired', 'Obsolete'].forEach((status) => {
                expect(tmfUtils.isActive({ lifecycleStatus: status })).toBe(false);
            });
            expect(tmfUtils.isActive({})).toBe(false);
            expect(tmfUtils.isActive(null)).toBe(false);
        });
    });

    describe('Has References', function() {
        const endpoint = { appSsl: false, host: 'localhost', port: 1234, apiPath: '/api' };
        const getUtils = () => ({
            getAPIURL: (ssl, host, port, path) => 'http://' + host + ':' + port + path
        });
        const getTmfUtilsWithAxios = function(axios) {
            return proxyquire('../../lib/tmfUtils', {
                './../config': config,
                './utils': getUtils(),
                axios: axios
            });
        };

        it('should return true and stop when a query returns results', async () => {
            const axios = { get: jasmine.createSpy('get').and.returnValue(Promise.resolve({ data: [{ id: '1' }] })) };
            const result = await getTmfUtilsWithAxios(axios).hasReferences([
                { endpoint: endpoint, path: '/productOffering?productSpecification.id=1' },
                { endpoint: endpoint, path: '/productSpecification' }
            ]);

            expect(result).toBe(true);
            expect(axios.get.calls.count()).toBe(1);
            expect(axios.get).toHaveBeenCalledWith(
                'http://localhost:1234/api/productOffering?productSpecification.id=1&fields=id&limit=1');
        });

        it('should return false when no query returns results', async () => {
            const axios = { get: jasmine.createSpy('get').and.returnValue(Promise.resolve({ data: [] })) };
            const result = await getTmfUtilsWithAxios(axios).hasReferences([
                { endpoint: endpoint, path: '/productOffering?productSpecification.id=1' },
                { endpoint: endpoint, path: '/productSpecification' }
            ]);

            expect(result).toBe(false);
            expect(axios.get).toHaveBeenCalledWith('http://localhost:1234/api/productSpecification?fields=id&limit=1');
        });

        it('should reject when a query fails', async () => {
            const axios = { get: () => Promise.reject(new Error('fail')) };
            let error = null;
            try {
                await getTmfUtilsWithAxios(axios).hasReferences([
                    { endpoint: endpoint, path: '/productSpecification' }
                ]);
            } catch (err) {
                error = err;
            }
            expect(error).not.toBe(null);
        });
    });
});
