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

const { normalizeDashboards } = require('../../lib/analyticsDashboards');

describe('Analytics dashboards normalization', () => {
    it('accepts and trims a valid list', () => {
        const result = normalizeDashboards([
            { label: ' Spend Analysis ', dashboardId: ' dashboard-spend ', roles: ['all'] },
            { label: 'Traffic Analysis', dashboardId: 'dashboard-traffic', roles: ['seller', 'orgAdmin', 'admin'] }
        ]);

        expect(result).toEqual({
            errors: [],
            value: [
                { label: 'Spend Analysis', dashboardId: 'dashboard-spend', roles: ['all'] },
                { label: 'Traffic Analysis', dashboardId: 'dashboard-traffic', roles: ['seller', 'orgAdmin', 'admin'] }
            ]
        });
    });

    it('accepts an empty list', () => {
        expect(normalizeDashboards([])).toEqual({ errors: [], value: [] });
    });

    it('collapses the roles to all when all is selected and removes duplicated roles', () => {
        const result = normalizeDashboards([
            { label: 'Spend', dashboardId: 'dashboard-spend', roles: ['seller', 'all', 'admin'] },
            { label: 'Traffic', dashboardId: 'dashboard-traffic', roles: ['seller', 'seller'] }
        ]);

        expect(result.value[0].roles).toEqual(['all']);
        expect(result.value[1].roles).toEqual(['seller']);
    });

    it('rejects a value that is not a list', () => {
        expect(normalizeDashboards({ businessInsightsLear: 'id' })).toEqual({
            errors: ['analyticsDashboards must be a list'],
            value: null
        });
        expect(normalizeDashboards(null).errors).toEqual(['analyticsDashboards must be a list']);
    });

    it('reports every invalid entry', () => {
        const result = normalizeDashboards([
            'dashboard',
            { label: '', dashboardId: ' ', roles: [] },
            { label: 'A', dashboardId: 'dup', roles: ['buyer'] },
            { label: 'B', dashboardId: 'dup', roles: 'all' }
        ]);

        expect(result).toEqual({
            errors: [
                'analyticsDashboards[0] must be an object',
                'analyticsDashboards[1].label is required and must be non-empty',
                'analyticsDashboards[1].dashboardId is required and must be non-empty',
                'analyticsDashboards[1].roles must be a non-empty list',
                'analyticsDashboards[2].roles contains an unknown role: buyer',
                'analyticsDashboards[3].dashboardId is duplicated',
                'analyticsDashboards[3].roles must be a non-empty list'
            ],
            value: null
        });
    });

    describe('legacy fixed-slot object', () => {
        it('is converted to a list when allowed', () => {
            const result = normalizeDashboards({
                businessInsightsNonLear: 'dashboard-non-lear',
                businessInsightsLear: 'dashboard-lear',
                usageMonitor: 'dashboard-usage'
            }, { allowLegacy: true });

            expect(result).toEqual({
                errors: [],
                value: [
                    { label: 'Traffic Analysis', dashboardId: 'dashboard-non-lear', roles: ['seller'] },
                    { label: 'Financial Analysis', dashboardId: 'dashboard-lear', roles: ['orgAdmin'] },
                    { label: 'Usage Monitor', dashboardId: 'dashboard-usage', roles: ['admin'] }
                ]
            });
        });

        it('skips empty slots', () => {
            const result = normalizeDashboards({
                businessInsightsNonLear: 'dashboard-non-lear',
                businessInsightsLear: '',
                usageMonitor: undefined
            }, { allowLegacy: true });

            expect(result.value).toEqual([
                { label: 'Traffic Analysis', dashboardId: 'dashboard-non-lear', roles: ['seller'] }
            ]);
        });

        it('merges the roles of slots configured with the same dashboard', () => {
            const result = normalizeDashboards({
                businessInsightsNonLear: 'dashboard-business',
                businessInsightsLear: 'dashboard-business',
                usageMonitor: 'dashboard-usage'
            }, { allowLegacy: true });

            expect(result.value).toEqual([
                { label: 'Traffic Analysis', dashboardId: 'dashboard-business', roles: ['seller', 'orgAdmin'] },
                { label: 'Usage Monitor', dashboardId: 'dashboard-usage', roles: ['admin'] }
            ]);
        });

        it('still accepts the list format when legacy is allowed', () => {
            const dashboards = [{ label: 'Spend', dashboardId: 'dashboard-spend', roles: ['all'] }];

            expect(normalizeDashboards(dashboards, { allowLegacy: true })).toEqual({ errors: [], value: dashboards });
        });
    });
});
