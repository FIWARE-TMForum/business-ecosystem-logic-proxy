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

'use strict';

const proxyquire = require('proxyquire').noCallThru();

describe('Analytics Controller', () => {
    let axiosMock;
    let configMock;
    let controller;
    let loggerErrorSpy;

    const loadController = () => {
        return proxyquire('../../controllers/analytics', {
            axios: axiosMock,
            '../config': configMock,
            '../lib/utils': {
                hasRole: (user, roleName) => {
                    return user != null && Array.isArray(user.roles) && user.roles.some((role) => {
                        return role.name.toLowerCase() === roleName.toLowerCase()
                    })
                }
            },
            './../lib/logger': {
                logger: {
                    getLogger: () => ({ error: loggerErrorSpy })
                }
            }
        }).analytics();
    };

    const makeResponse = () => {
        const res = jasmine.createSpyObj('res', ['status', 'json']);
        res.status.and.returnValue(res);
        return res;
    };

    const makeUser = (roleNames) => {
        const roles = Array.isArray(roleNames) ? roleNames : [roleNames];

        return {
            userId: 'individual-user-1',
            partyId: 'urn:party:organization:1',
            accessToken: 'dome-verifier-access-token',
            roles: roles.map((roleName) => ({ name: roleName }))
        }
    };

    const mockSupersetSuccess = () => {
        axiosMock.request.and.returnValue(Promise.resolve({
            headers: {},
            data: {
                token: 'guest-token'
            }
        }));
    };

    const makeRequest = (dashboardId, roleNames) => ({
        body: JSON.stringify({ dashboardId: dashboardId }),
        user: makeUser(roleNames)
    });

    beforeEach(() => {
        axiosMock = jasmine.createSpyObj('axios', ['request']);
        loggerErrorSpy = jasmine.createSpy('logger.error');

        configMock = {
            roles: {
                admin: 'admin',
                customer: 'Buyer',
                seller: 'Seller',
                orgAdmin: 'orgAdmin'
            },
            analyticsEnabled: true,
            analyticsDashboards: [
                { label: 'Spend Analysis', dashboardId: 'dashboard-spend', roles: ['all'] },
                { label: 'Traffic Analysis', dashboardId: 'dashboard-traffic', roles: ['seller'] },
                { label: 'Financial Analysis', dashboardId: 'dashboard-financial', roles: ['orgAdmin'] },
                { label: 'Usage Monitor', dashboardId: 'dashboard-usage', roles: ['admin'] },
                { label: 'Providers', dashboardId: 'dashboard-providers', roles: ['seller', 'orgAdmin'] }
            ],
            analyticsSuperset: {
                url: 'https://superset.example.com/',
                guestTokenPath: '/api/v1/dome/guest_token/'
            }
        };

        controller = loadController();
    });

    describe('getGuestToken', () => {
        const getGuestToken = (req) => {
            const res = makeResponse();
            return controller.getGuestToken(req, res).then(() => res);
        };

        it('returns 403 when analytics is disabled', (done) => {
            configMock.analyticsEnabled = false;

            getGuestToken(makeRequest('dashboard-spend', configMock.roles.customer)).then((res) => {
                expect(res.status).toHaveBeenCalledWith(403);
                expect(res.json).toHaveBeenCalledWith({ error: 'Analytics is disabled' });
                expect(axiosMock.request).not.toHaveBeenCalled();
                done();
            });
        });

        it('returns 400 when the body is invalid', (done) => {
            const req = {
                body: '{invalid-json',
                user: makeUser(configMock.roles.customer)
            };

            getGuestToken(req).then((res) => {
                expect(res.status).toHaveBeenCalledWith(400);
                expect(res.json).toHaveBeenCalledWith({ error: 'Invalid body' });
                expect(axiosMock.request).not.toHaveBeenCalled();
                done();
            });
        });

        it('returns 400 when the dashboardId is missing', (done) => {
            const req = {
                body: JSON.stringify({ tab: 'businessInsights' }),
                user: makeUser(configMock.roles.customer)
            };

            getGuestToken(req).then((res) => {
                expect(res.status).toHaveBeenCalledWith(400);
                expect(res.json).toHaveBeenCalledWith({ error: 'A dashboardId is required' });
                expect(axiosMock.request).not.toHaveBeenCalled();
                done();
            });
        });

        it('returns 404 when the dashboard is not configured', (done) => {
            getGuestToken(makeRequest('unknown-dashboard', configMock.roles.admin)).then((res) => {
                expect(res.status).toHaveBeenCalledWith(404);
                expect(res.json).toHaveBeenCalledWith({ error: 'Analytics dashboard not found' });
                expect(axiosMock.request).not.toHaveBeenCalled();
                done();
            });
        });

        [
            ['dashboard-traffic', 'Buyer', 'a buyer requests a seller dashboard'],
            ['dashboard-financial', 'Seller', 'a seller requests an orgAdmin dashboard'],
            ['dashboard-usage', 'orgAdmin', 'an orgAdmin requests an admin dashboard']
        ].forEach(([dashboardId, roleName, description]) => {
            it(`returns 403 when ${description}`, (done) => {
                getGuestToken(makeRequest(dashboardId, roleName)).then((res) => {
                    expect(res.status).toHaveBeenCalledWith(403);
                    expect(res.json).toHaveBeenCalledWith({ error: 'You are not authorized to access this dashboard' });
                    expect(axiosMock.request).not.toHaveBeenCalled();
                    done();
                });
            });
        });

        [
            ['dashboard-spend', 'Buyer'],
            ['dashboard-traffic', 'Seller'],
            ['dashboard-financial', 'orgAdmin'],
            ['dashboard-usage', 'admin'],
            ['dashboard-providers', 'orgAdmin']
        ].forEach(([dashboardId, roleName]) => {
            it(`returns a guest token for ${dashboardId} when the user has role ${roleName}`, (done) => {
                mockSupersetSuccess();

                getGuestToken(makeRequest(dashboardId, roleName)).then((res) => {
                    expect(axiosMock.request.calls.count()).toBe(1);
                    expect(axiosMock.request.calls.argsFor(0)[0]).toEqual({
                        method: 'POST',
                        url: 'https://superset.example.com/api/v1/dome/guest_token/',
                        data: {
                            dashboard: dashboardId
                        },
                        headers: {
                            'Content-Type': 'application/json',
                            Authorization: 'Bearer dome-verifier-access-token'
                        }
                    });
                    expect(res.status).toHaveBeenCalledWith(200);
                    expect(res.json).toHaveBeenCalledWith({
                        dashboardId: dashboardId,
                        token: 'guest-token'
                    });
                    done();
                });
            });
        });

        it('does not grant a role whose name is not configured', (done) => {
            delete configMock.roles.orgAdmin;

            getGuestToken(makeRequest('dashboard-financial', 'orgAdmin')).then((res) => {
                expect(res.status).toHaveBeenCalledWith(403);
                expect(axiosMock.request).not.toHaveBeenCalled();
                done();
            });
        });

        it('returns 500 when the analytics service is not configured', (done) => {
            configMock.analyticsSuperset.url = '';

            getGuestToken(makeRequest('dashboard-spend', configMock.roles.customer)).then((res) => {
                expect(res.status).toHaveBeenCalledWith(500);
                expect(res.json).toHaveBeenCalledWith({ error: 'Analytics service is not configured' });
                expect(axiosMock.request).not.toHaveBeenCalled();
                done();
            });
        });

        it('returns 502 when Superset fails', (done) => {
            axiosMock.request.and.returnValue(Promise.reject({ response: { status: 500 } }));

            getGuestToken(makeRequest('dashboard-spend', configMock.roles.customer)).then((res) => {
                expect(res.status).toHaveBeenCalledWith(502);
                expect(res.json).toHaveBeenCalledWith({ error: 'It was not possible to generate the analytics guest token' });
                expect(loggerErrorSpy).toHaveBeenCalledWith('Superset guest token request failed with HTTP 500');
                done();
            });
        });

        it('uses the configured Superset guest-token path without requiring a leading slash', (done) => {
            configMock.analyticsSuperset.guestTokenPath = 'custom/dome/guest_token/';
            mockSupersetSuccess();

            getGuestToken(makeRequest('dashboard-traffic', configMock.roles.seller)).then((res) => {
                expect(axiosMock.request.calls.argsFor(0)[0].url).toBe('https://superset.example.com/custom/dome/guest_token/');
                expect(res.status).toHaveBeenCalledWith(200);
                done();
            });
        });
    });

    describe('getDashboardList', () => {
        const getDashboardList = (roleNames) => {
            const res = makeResponse();
            controller.getDashboardList({ user: makeUser(roleNames) }, res);
            return res;
        };

        it('returns 403 when analytics is disabled', () => {
            configMock.analyticsEnabled = false;

            const res = getDashboardList(configMock.roles.admin);

            expect(res.status).toHaveBeenCalledWith(403);
            expect(res.json).toHaveBeenCalledWith({ error: 'Analytics is disabled' });
        });

        it('returns only the dashboards open to all users for a buyer', () => {
            const res = getDashboardList(configMock.roles.customer);

            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.json).toHaveBeenCalledWith([
                { dashboardId: 'dashboard-spend', label: 'Spend Analysis' }
            ]);
        });

        it('checks each dashboard independently and keeps the configured order', () => {
            const res = getDashboardList([configMock.roles.seller, configMock.roles.orgAdmin, configMock.roles.admin]);

            expect(res.json).toHaveBeenCalledWith([
                { dashboardId: 'dashboard-spend', label: 'Spend Analysis' },
                { dashboardId: 'dashboard-traffic', label: 'Traffic Analysis' },
                { dashboardId: 'dashboard-financial', label: 'Financial Analysis' },
                { dashboardId: 'dashboard-usage', label: 'Usage Monitor' },
                { dashboardId: 'dashboard-providers', label: 'Providers' }
            ]);
        });

        it('returns the dashboards of any of the user roles', () => {
            const res = getDashboardList(configMock.roles.orgAdmin);

            expect(res.json).toHaveBeenCalledWith([
                { dashboardId: 'dashboard-spend', label: 'Spend Analysis' },
                { dashboardId: 'dashboard-financial', label: 'Financial Analysis' },
                { dashboardId: 'dashboard-providers', label: 'Providers' }
            ]);
        });

        it('returns an empty list when no dashboards are configured', () => {
            configMock.analyticsDashboards = [];

            const res = getDashboardList(configMock.roles.admin);

            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.json).toHaveBeenCalledWith([]);
        });
    });
});
