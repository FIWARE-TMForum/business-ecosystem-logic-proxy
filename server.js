const authorizeService = require('./controllers/authorizeService').authorizeService;
const apiKeyService = require('./controllers/apiKeyService').apiKeyService;
const slaService = require('./controllers/slaService').slaService;
const reputationService = require('./controllers/reputationService').reputationService;
const recommendationService = require('./controllers/recommendationService').recommendationService;
const promotionService = require('./controllers/promotionService').promotionService;
const idpService = require('./controllers/idpsService').idpService;
const bodyParser = require('body-parser');
const base64url = require('base64url');
const config = require('./config');
const constants = require('constants');
const cookieParser = require('cookie-parser');
const express = require('express');
const fs = require('fs');
const https = require('https');
const i18n = require('i18n-2');
const logger = require('./lib/logger').logger.getLogger('Server');
const mongoose = require('mongoose');
const onFinished = require('on-finished');
const passport = require('passport');
const path = require('path');
const session = require('express-session');
const shoppingCart = require('./controllers/shoppingCart').shoppingCart;
const domeBlog = require('./controllers/domeBlog').domeBlog;
const catalog = require('./controllers/tmf-apis/catalog').catalog;
const management = require('./controllers/management').management;
const multer = require('multer');
const tmf = require('./controllers/tmf').tmf();
const admin = require('./controllers/admin').admin();
const stats = require('./controllers/stats').stats();
const analytics = require('./controllers/analytics').analytics();
const payment = require('./controllers/payment').payment();
const contactUs = require('./controllers/contactUs').contactUs();
const compliance = require('./controllers/compliance').compliance;
const url = require('url');
const utils = require('./lib/utils');
const authModule = require('./lib/auth');
const uuidv4 = require('uuid').v4;
const certsValidator = require('./lib/certificate').certsValidator
const buildRequestJWT = require('./lib/strategies/vc').buildRequestJWT
const simulator = require('./controllers/simulator').simulator();
const { indexes } = require('./lib/indexes')
const operator = require('./lib/operator').operator
const { filteredPagination } = require('./lib/filteredPagination')

const debug = !(process.env.NODE_ENV == 'production');
const SEARCH_FILTERS_COLLECTION = 'config'
const SEARCH_FILTERS_CONFIG_ID = 'search-filters'
const FEATURE_FLAGS_COLLECTION = 'config'
const FEATURE_FLAGS_CONFIG_ID = 'feature-flags'
const FEATURE_FLAGS = [
    'purchaseEnabled',
    'dataSpaceEnabled',
    'catalogManagementEnabled',
    'dspEnabled',
    'quotesEnabled',
    'tenderingEnabled',
    'launchValidationEnabled',
    'tenderDevButtonsOpenCloseEnabled',
    'sovereigntyAssessmentEnabled'
]

// OAuth2 Came From Field
const OAUTH2_CAME_FROM_FIELD = 'came_from_path';

const PORT = config.https.enabled
	? config.https.port || 443 // HTTPS
	: config.port || 80; // HTTP

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

// External login enabled
const extLogin = config.extLogin == true;
const showLocal = config.showLocalLogin == true;
const showVC = config.showVCLogin == true;
const editParty = config.editParty == true;

(async () => {

// Local auth method
const auth = await authModule.auth(config.oauth2);

/////////////////////////////////////////////////////////////////////
////////////////////////// MONGOOSE CONFIG //////////////////////////
/////////////////////////////////////////////////////////////////////

let mongoCredentials = '';

if (config.mongoDb.user && config.mongoDb.password) {
    mongoCredentials = config.mongoDb.user + ':' + config.mongoDb.password + '@';
}

const mongoUrl =
    'mongodb://' + mongoCredentials + config.mongoDb.server + ':' + config.mongoDb.port + '/' + config.mongoDb.db;

mongoose.connect(mongoUrl).then(() => {
    logger.info('Connection with MongoDB created');
}).catch((err) => {
    logger.error('Cannot connect to MongoDB - ' + err.name + ' (' + err.code + '): ' + err.message);
})

mongoose.connection.on('disconnected', function() {
    logger.error('Connection with MongoDB lost');
});

mongoose.connection.on('reconnected', function() {
    logger.info('Connection with MongoDB reopened');
});

/////////////////////////////////////////////////////////////////////
////////////////////////////// EXPRESS //////////////////////////////
/////////////////////////////////////////////////////////////////////

var app = express();
app.set('port', PORT);

// Attach i18n to express
i18n.expressBind(app, {
    locales: ['en', 'es', 'de']
});

// Session
app.use(
    session({
        secret: config.sessionSecret,
        resave: true,
        saveUninitialized: true
    })
);

app.use(cookieParser());

app.use(
    bodyParser.text({
        type: function(req) {
            const contentType = req.headers['content-type'] || '';
            return !contentType.startsWith('multipart/form-data');
        },
        limit: '50mb'
    })
);

app.use(function(req, res, next) {
    req.i18n.setLocaleFromCookie();
    next();
});

// Logging Handler
app.use(function(req, res, next) {
    req.id = uuidv4();

    utils.log(logger, 'debug', req, 'Headers: ' + JSON.stringify(req.headers));
    utils.log(logger, 'debug', req, 'Body: ' + JSON.stringify(req.body));

    onFinished(res, function(err, res) {
        var logLevel = Math.floor(res.statusCode / 100) < 4 ? 'info' : 'warn';
        utils.log(logger, logLevel, req, 'Status: ' + res.statusCode);
    });

    next();
});

app.locals.taxRate = config.taxRate || 20;

/////////////////////////////////////////////////////////////////////
//////////////////////////////// APIs ///////////////////////////////
/////////////////////////////////////////////////////////////////////

// Middleware: Add CORS headers. Handle OPTIONS requests.
app.use(function(req, res, next) {
    'use strict';
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'HEAD, POST, GET, PATCH, PUT, OPTIONS, DELETE');
    res.header('Access-Control-Allow-Headers', 'origin, content-type, X-Auth-Token, Tenant-ID, Authorization, X-Organization, x-terms-accepted, ' + filteredPagination.TOKEN_HEADER_LOWER);
    const exposedHeaders = [filteredPagination.TOKEN_HEADER_LOWER, 'x-total-count'];
    if (config.corsExposeRedirect) {
        exposedHeaders.push('X-Redirect-URL');
    }
    res.header('Access-Control-Expose-Headers', exposedHeaders.join(', '));

    if (req.method == 'OPTIONS') {
        utils.log(logger, 'debug', req, 'CORS request');

        res.status(200);
        res.header('Content-Length', '0');
        res.send();
        res.end();
    } else {
        next();
    }
});

/////////////////////////////////////////////////////////////////////
////////////////////////////// PASSPORT /////////////////////////////
/////////////////////////////////////////////////////////////////////

var getOAuth2State = function(path) {
    var state = {};
    state[OAUTH2_CAME_FROM_FIELD] = path;
    var encodedState = base64url(JSON.stringify(state));
    return encodedState;
};

var ensureAuthenticated = function(req, res, next) {
    if (!req.isAuthenticated()) {
        var encodedState = getOAuth2State(req.url);
        // This action will redirect the user the FIWARE Account portal,
        // so the next callback is not required to be called

        passport.authenticate(config.oauth2.provider, { scope: auth.getScope(), state: encodedState })(req, res);
    } else {
        next();
    }
};

var failIfNotAuthenticated = function(req, res, next) {
    if (!req.isAuthenticated()) {
        res.status(401);
        res.json({ error: 'You need to be authenticated to access this resource' });
        res.end();
    } else {
        next();
    }
};

// Configure Passport to use FIWARE as authentication strategy
passport.serializeUser(function(user, done) {
    done(null, user);
});

passport.deserializeUser(function(obj, done) {
    done(null, obj);
});

// Passport middlewares
app.use(passport.initialize());
app.use(passport.session());

// Load local strategy

let idps = {};

if (!config.siop.enabled) {
    passport.use(config.oauth2.provider, auth.STRATEGY);

    // Handler for default logging
    app.all(config.logInPath, function(req, res) {
        var encodedState = getOAuth2State(utils.getCameFrom(req));

        passport.authenticate(config.oauth2.provider, { scope: auth.getScope(), state: encodedState })(req, res);
    });

    // Handler for the callback
    app.get('/auth/' + config.oauth2.provider + '/callback', passport.authenticate(config.oauth2.provider, { failureRedirect: '/error' }), function(req, res) {
        console.log(' =========================================================================================== ')
        var state = JSON.parse(base64url.decode(req.query.state));
        var redirectPath = state[OAUTH2_CAME_FROM_FIELD] !== undefined ? state[OAUTH2_CAME_FROM_FIELD] : '/';

        if (config.externalPortal == null || config.externalPortal == ''){
            // Using local new GUI
            res.redirect('/dashboard?token=local');
        } else {
            // Using an external portal
            res.header('Access-Control-Allow-Origin', config.externalPortal)
            res.header("Access-Control-Allow-Credentials", true);

            res.redirect(`${config.externalPortal}/dashboard?token=` + req.user.accessToken);
        }
    });

    idps['local'] = auth
}

const addIdpStrategy = async (idp) => {
    let extAuth = await authModule.auth(idp);
    passport.use(idp.idpId, extAuth.STRATEGY);

    // Handler for default logging
    console.log(`/login/${idp.idpId}`);
    app.all(`/login/${idp.idpId}`, function(req, res) {
        console.log("--------------------------- Loggin");
        console.log(idp);
        console.log(extAuth);
        const encodedState = getOAuth2State(utils.getCameFrom(req));

        passport.authenticate(idp.idpId, { scope: extAuth.getScope(), state: encodedState })(req, res);
    });

    // Handler for the callback
    console.log(`/auth/${idp.idpId}/callback`);
    app.get(`/auth/${idp.idpId}/callback`, passport.authenticate(idp.idpId, { failureRedirect: '/error' }), function(req, res) {
        const state = JSON.parse(base64url.decode(req.query.state));
        const redirectPath = state[OAUTH2_CAME_FROM_FIELD] !== undefined ? state[OAUTH2_CAME_FROM_FIELD] : '/';

        res.redirect(redirectPath);
    });

    return extAuth;
}

// Load other stragies if external IDPs are enabled
if (extLogin) {
    // Load IDPs from database
    const externalIdps = await idpService.getDBIdps();

    externalIdps.forEach(async (idp) => {
        console.log("===========================");
        console.log(idp);

        const extAuth = await addIdpStrategy(idp);
        //authMiddleware.addIdp(idp, extAuth);
        idps[idp.idpId] = extAuth;
    });
}

if (config.siop.enabled) {
    let siopAuth = await authModule.auth(config.siop);
    passport.use(config.siop.provider, siopAuth.STRATEGY);

    if (!config.siop.isRedirection) {
        app.get('/auth/' + config.siop.provider + '/callback', (req, res, next) => {
            // Certificate verification
            // TODO: Check if it is possible to have different callback URLs
            // in the verifier
            if (req.query && req.query.state && req.query.state.startsWith('cert:')) {
                certsValidator.loadCredential(req, res)
            } else {
                // Login request
                passport.authenticate(config.siop.provider)(req, res, next)
            }
        });

        app.get(config.siop.pollPath, (req, res, next) => {
            // const encodedState = getOAuth2State(utils.getCameFrom(req));
            const encodedState = req.query.state
            passport.authenticate(config.siop.provider, { poll: true, state: encodedState })(req, res, next);
        });

        app.get(config.siop.pollCertPath, certsValidator.checkStatus)
    } else {
        app.get('/auth/' + config.siop.provider + '/callback',
            (req, res, next) => {
                if (req.query.error !== undefined) {
                    const timedOut = req.query.error === 'access_denied' && req.query.error_description === 'login_timeout';
                    return res.redirect(timedOut ? '/dashboard?loginError=timeout' : '/dashboard?loginError=failed');
                }
                next();
            },
            passport.authenticate(config.siop.provider, { failureRedirect: '/' }),
            (req, res) => {
                console.log('---------> Redirecting to dashboard')
                res.redirect('/dashboard?token=local');
            });

        app.get('/auth/' + config.siop.provider + '/request.jwt', (req, res) => {
            res.send(buildRequestJWT(config.siop))
        })
    }

    idps['local'] = siopAuth
}

const authMiddleware = authModule.authMiddleware(idps);

// Handler to destroy sessions
app.all(config.logOutPath, function(req, res) {
    // Destroy the session and redirect the user to the main page
    req.session.destroy();

    let redirUrl = '/'

    res.redirect(redirUrl);
});

// Config endpoint
const fetchData = async () => {
    result = await indexes.search('defaultcatalog', {})
    return (result.length === 0 || result.length > 1)? '' : result[0].default_id
}

const getDefaultSearchFilters = () => {
    return {
        primaryCategoriesMode: 'catalogFirstLevel',
        primaryRootName: '',
        filters: []
    }
}

const normalizeSearchFilterDefaults = (searchFilters) => {
    const normalized = Object.assign({}, searchFilters)

    if (Array.isArray(searchFilters.filters)) {
        normalized.filters = searchFilters.filters.map((filter) => {
            if (filter == null || typeof filter !== 'object' || Array.isArray(filter)) {
                return filter
            }

            if (filter.source !== 'categoryRoot') {
                return filter
            }

            if (Object.prototype.hasOwnProperty.call(filter, 'offerFormPlacement')) {
                return filter
            }

            return Object.assign({}, filter, {
                offerFormPlacement: 'none'
            })
        })
    }

    return normalized
}

const fetchSearchFilters = async () => {
    try {
        const result = await indexes.search(SEARCH_FILTERS_COLLECTION, { id: SEARCH_FILTERS_CONFIG_ID, limit: 1 })

        if (result.length === 0 || result[0].searchFilters == null || typeof result[0].searchFilters !== 'object') {
            return getDefaultSearchFilters()
        }

        return normalizeSearchFilterDefaults(result[0].searchFilters)
    } catch (e) {
        return getDefaultSearchFilters()
    }
}

const getDefaultFeatureFlags = () => {
    return FEATURE_FLAGS.reduce((features, feature) => {
        features[feature] = config[feature] === true
        return features
    }, {})
}

const normalizeFeatureFlagOverrides = (features) => {
    if (features == null || typeof features !== 'object' || Array.isArray(features)) {
        return {}
    }

    return FEATURE_FLAGS.reduce((overrides, feature) => {
        if (typeof features[feature] === 'boolean') {
            overrides[feature] = features[feature]
        }
        return overrides
    }, {})
}

const applyFeatureFlags = (features) => {
    FEATURE_FLAGS.forEach((feature) => {
        config[feature] = features[feature]
    })

    return features
}

const fetchFeatureFlags = async () => {
    const defaultFeatureFlags = getDefaultFeatureFlags()

    try {
        const result = await indexes.search(FEATURE_FLAGS_COLLECTION, { id: FEATURE_FLAGS_CONFIG_ID, limit: 1 })

        if (result.length === 0 || result[0].features == null || typeof result[0].features !== 'object') {
            return applyFeatureFlags(defaultFeatureFlags)
        }

        return applyFeatureFlags(Object.assign(defaultFeatureFlags, normalizeFeatureFlagOverrides(result[0].features)))
    } catch (e) {
        return applyFeatureFlags(defaultFeatureFlags)
    }
}

//Remove failIfNotAuthenticated because they want non-logged users to also be able to give feedback
app.use('/feedback', authMiddleware.headerAuthentication)
app.post('/feedback', async (req,res) => {
    try {
        feedback = JSON.parse(req.body)
        const rating = feedback.rating
        if (!!rating && rating > 0 && rating < 6){
            const mongoFb = {
                rating: feedback.rating,
                description: feedback.description,
                type: feedback.type,
                creation_date: new Date().toISOString()
            }
            indexes.indexDocument('feedback', uuidv4(), mongoFb)
            res.send(mongoFb)
        }else{
            res.status(422).send('Feedback body is not correct')
        }
    }
    catch{
        res.status(500).send('Error indexing the feedback')
    }
})

app.post('/contact-us', contactUs.sendNotification);

app.post('/domeblog', authMiddleware.headerAuthentication, failIfNotAuthenticated, domeBlog.create);
app.get('/domeblog', domeBlog.listEntries);
app.get('/domeblog/:id', domeBlog.getById);
app.patch('/domeblog/:id', authMiddleware.headerAuthentication, failIfNotAuthenticated, domeBlog.updateById);
app.delete('/domeblog/:id',  authMiddleware.headerAuthentication, failIfNotAuthenticated, domeBlog.deleteById);


config.defaultId = await fetchData()
await fetchFeatureFlags()
await admin.loadAnalyticsConfig()
await admin.loadSearchConfig()
app.get('/config', async (_, res) => {
    // Reload the defaultId if it has been during the operation
    config.defaultId = await fetchData()
    const searchFilters = await fetchSearchFilters()
    const featureFlags = await fetchFeatureFlags()
    const analyticsConfig = await admin.loadAnalyticsConfig()
    const searchConfig = await admin.loadSearchConfig()

    res.send({
        siop: {
            enabled: config.siop.enabled,
            isRedirection: config.siop.isRedirection,
            pollPath: config.siop.pollPath,
            pollCertPath: config.siop.pollCertPath,
            clientID: config.siop.clientID,
            callbackURL: config.siop.callbackURL,
            verifierHost: config.siop.verifierHost,
            verifierQRCodePath: config.siop.verifierQRCodePath,
            requestUri: config.siop.requestUri
        },
        roles: {
            seller: config.roles.seller,
            customer: config.roles.customer,
            admin: config.roles.admin,
            orgAdmin: config.roles.orgAdmin,
            certifier: config.roles.certifier
        },
        chat: config.chatUrl,
        knowledgeBaseUrl: config.knowledgeUrl,
        ticketingUrl: config.ticketingUrl,
        matomoId: config.matomoId,
        matomoUrl: config.matomoUrl,
        googleTagManagerId: config.googleTagManagerId,
        searchEnabled: searchConfig.searchUrl !== '',
        domeTrust: config.domeTrust,
        domeAbout: config.domeAbout,
        domeRegister: config.domeRegister,
        domeRegisterCustomer: config.domeRegisterCustomer,
        domeRegistrationForm: config.domeRegistrationForm,
        domeOnboardingGuidelines: config.domeOnboardingGuidelines,
        domeGuidelines: config.domeGuidelines,
        domePublish: config.domePublish,
        purchaseEnabled: featureFlags.purchaseEnabled,
        dataSpaceEnabled: featureFlags.dataSpaceEnabled,
        catalogManagementEnabled: featureFlags.catalogManagementEnabled,
        dspEnabled: featureFlags.dspEnabled,
        quoteApi: config.quoteApi,
        defaultId: config.defaultId,
        paymentGateway: config.paymentGateway,
        analytics: analyticsConfig.analytics,
        analyticsEnabled: analyticsConfig.analyticsEnabled,
        theme: config.theme,
        quotesEnabled: featureFlags.quotesEnabled,
        tenderingEnabled: featureFlags.tenderingEnabled,
        learUrl: config.learUrl,
        launchValidationEnabled: featureFlags.launchValidationEnabled,
        searchFilters: searchFilters,
        tenderDevButtonsOpenCloseEnabled: featureFlags.tenderDevButtonsOpenCloseEnabled,
        sovereigntyAssessmentEnabled: featureFlags.sovereigntyAssessmentEnabled
    })
})

app.get('/stats', stats.getStats)
app.get('/stats/provider/:organizationId', stats.getProviderStats)

app.get('/analytics/dashboards', authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, failIfNotAuthenticated, async (req, res, next) => {
    await admin.loadAnalyticsConfig()
    next()
}, analytics.getDashboardList)

app.post('/analytics/guest-token', authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, failIfNotAuthenticated, async (req, res, next) => {
    await admin.loadAnalyticsConfig()
    next()
}, analytics.getGuestToken)

app.get('/offering/:id/launch', authMiddleware.headerAuthentication, failIfNotAuthenticated, catalog.checkOfferingLaunch);

/////////////////////////////////////////////////////////////////////
/////////////////////////// SHOPPING CART ///////////////////////////
/////////////////////////////////////////////////////////////////////

const checkMongoUp = function(req, res, next) {
    // We lost connection!
    if (mongoose.connection.readyState !== 1) {
        // Connection is down!

        res.status(500);
        res.json({ error: 'It was impossible to connect with the database. Please, try again in a few seconds.' });
        res.end();
    } else {
        next();
    }
};

app.use(
    config.shoppingCartPath + '/*',
    checkMongoUp,
    authMiddleware.headerAuthentication,
    authMiddleware.checkOrganizations,
    authMiddleware.setPartyObj,
    failIfNotAuthenticated
);
app.get(config.shoppingCartPath + '/item/', shoppingCart.getCart);
app.post(config.shoppingCartPath + '/item/', shoppingCart.add);
app.get(config.shoppingCartPath + '/item/:id', shoppingCart.getItem);
app.delete(config.shoppingCartPath + '/item/:id', shoppingCart.remove);
app.post(config.shoppingCartPath + '/empty', shoppingCart.empty);

/////////////////////////////////////////////////////////////////////
////////////////////////// MANAGEMENT API ///////////////////////////
/////////////////////////////////////////////////////////////////////

app.get('/version', management.getVersion);

/////////////////////////////////////////////////////////////////////
///////////////////////// AUTHORIZE SERVICE /////////////////////////
/////////////////////////////////////////////////////////////////////

app.use(config.apiKeyServicePath + '/*', checkMongoUp);
app.post(config.apiKeyServicePath + '/apiKeys', apiKeyService.getApiKey);
app.post(config.apiKeyServicePath + '/apiKeys/:apiKey/commit', apiKeyService.commitApiKey);

app.use(config.authorizeServicePath + '/*', checkMongoUp, authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, failIfNotAuthenticated);
app.post(config.authorizeServicePath + '/token', authorizeService.saveAppToken);
app.post(config.authorizeServicePath + '/read', authorizeService.getAppToken);

/////////////////////////////////////////////////////////////////////
///////////////////////// SLA SERVICE ///////////////////////////////
/////////////////////////////////////////////////////////////////////

app.use(config.slaServicePath + '/*', checkMongoUp, authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj);
app.get(config.slaServicePath + '/sla/:id', slaService.getSla);
app.post(config.slaServicePath + '/sla', failIfNotAuthenticated, slaService.saveSla);

/////////////////////////////////////////////////////////////////////
///////////////////////// RECOMMENDATIONS ///////////////////////////
/////////////////////////////////////////////////////////////////////

app.use(config.recommendationServicePath + "/*", checkMongoUp, authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj);
app.get(config.recommendationServicePath + '/recommendations/:id', failIfNotAuthenticated, recommendationService.getRecomList);
app.get(config.recommendationServicePath + '/recommendations', failIfNotAuthenticated, recommendationService.getAllRecomList);
app.post(config.recommendationServicePath + '/recommendations', failIfNotAuthenticated, recommendationService.setRecomList);

/////////////////////////////////////////////////////////////////////
///////////////////////// RECOMMENDATIONS ///////////////////////////
/////////////////////////////////////////////////////////////////////

app.use(config.promotionServicePath + "/*", checkMongoUp, authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj);
app.get(config.promotionServicePath + '/promotions/:id', failIfNotAuthenticated, promotionService.getPromotion);
app.put(config.promotionServicePath + '/promotions/:id', failIfNotAuthenticated, promotionService.updatePromotion);
app.delete(config.promotionServicePath + '/promotions/:id', failIfNotAuthenticated, promotionService.deletePromotion);
app.get(config.promotionServicePath + '/promotions', failIfNotAuthenticated, promotionService.getPromotions);
app.post(config.promotionServicePath + '/promotions', failIfNotAuthenticated, promotionService.createPromotion);

/////////////////////////////////////////////////////////////////////
///////////////////////// REPUTAION SERVICE /////////////////////////
/////////////////////////////////////////////////////////////////////
app.use(config.reputationServicePath + '/*', checkMongoUp);
app.use(config.reputationServicePath + '/reputation/set', checkMongoUp, authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, failIfNotAuthenticated);
app.get(config.reputationServicePath + '/reputation', reputationService.getOverallReputation);
app.get(config.reputationServicePath + '/reputation/:id/:consumerId', reputationService.getReputation);
app.post(config.reputationServicePath + '/reputation/set', reputationService.saveReputation);

/////////////////////////////////////////////////////////////////////
//////////////////////////// IDP SERVICE ////////////////////////////
/////////////////////////////////////////////////////////////////////

if (extLogin) {
    const setNewIdp = async function(idp) {
        const extAuth = await addIdpStrategy(idp);
        authMiddleware.addIdp(idp.idpId, extAuth);
    }

    const removeIdp = function(idp) {
        authMiddleware.removeIdp(idp.idpId);
    }

    idpService.setNewIdpProcessor(setNewIdp);
    idpService.setRemoveIdpProcessor(removeIdp);

    app.use(config.idpServicePath + '/*', checkMongoUp, authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, failIfNotAuthenticated);
    app.get(config.idpServicePath + '/', idpService.getIdps);
    app.post(config.idpServicePath + '/', idpService.createIdp);
    app.get(config.idpServicePath + '/:idpId', idpService.getIdp);
    app.delete(config.idpServicePath + '/:idpId', idpService.deleteIdp);
    app.put(config.idpServicePath + '/:idpId', idpService.updateIdp);
}

app.get('/logintoken', authMiddleware.headerAuthentication, function(req, res) {
    res.header('Access-Control-Allow-Origin', 'http://localhost:4200')
    res.header("Access-Control-Allow-Credentials", true);

    console.log('Returning user token')

    res.json(req.user)
});

// Public Paths are not protected by the Proxy
for (var p in config.publicPaths) {
    logger.debug('Public Path', config.publicPaths[p]);
    app.all(config.proxyPrefix + '/' + config.publicPaths[p], tmf.public);
}

//
// BILLING ENGINE
app.post('/billing/order', authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, simulator.simulate)
app.post('/billing/orderRaw', authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, simulator.simulateRaw)

//
// Access to TMForum APIs
//
app.patch('/admin/uploadcertificate/:specId', authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, (req, res) => {
    req.apiUrl = url.parse(req.url).path.substring(config.proxyPrefix.length);
    admin.uploadCertificate(req, res)
})

app.post('/admin/defaultcatalog', authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, (req, res) => {
    admin.updateDefaultCatalog(req, res)
})

app.post('/admin/defaultcatalog/create', authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, (req, res) => {
    admin.createDefaultCatalog(req, res)
})

app.patch('/config/filters', authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, (req, res) => {
    admin.updateSearchFiltersConfig(req, res)
})

app.patch('/config/features', authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, (req, res) => {
    admin.updateFeatureFlagsConfig(req, res)
})

app.get('/config/search', authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, (req, res) => {
    admin.getSearchConfig(req, res)
})

app.patch('/config/search', authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, (req, res) => {
    admin.updateSearchConfig(req, res)
})

app.get('/config/analytics', authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, (req, res) => {
    admin.getAnalyticsConfig(req, res)
})

app.patch('/config/analytics', authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, (req, res) => {
    admin.updateAnalyticsConfig(req, res)
})

app.get('/paymentInfo', authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, (req, res) => {
    payment.getPaymentInfo(req, res)
})

app.post(
    '/compliance/certificate',
    authMiddleware.headerAuthentication,
    authMiddleware.checkOrganizations,
    authMiddleware.setPartyObj,
    failIfNotAuthenticated,
    compliance.requestCertificate
)

app.get(
    '/compliance/certificate/:specId',
    authMiddleware.headerAuthentication,
    authMiddleware.checkOrganizations,
    authMiddleware.setPartyObj,
    failIfNotAuthenticated,
    compliance.getValidationStatus
)

app.delete(
    '/compliance/certificate/:specId',
    authMiddleware.headerAuthentication,
    authMiddleware.checkOrganizations,
    authMiddleware.setPartyObj,
    failIfNotAuthenticated,
    compliance.cancelValidation
)

const adminRegex = new RegExp(`^\/admin\/(.*)\/?$`)
app.all(adminRegex, authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, (req, res) => {
    req.apiUrl = url.parse(req.url).path.substring(config.proxyPrefix.length);
    admin.checkPermissions(req, res)
})

const paths = Object.values(config.endpoints).map(endpoint => endpoint.path);
const regexPattern = new RegExp(`^\/(${paths.join('|')})\/(.*)\/?$`);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB per file
  },
});

app.all(regexPattern, (req, res, next) => {
    // Process multipart if needed
    const contentType = req.headers['content-type'] || '';
    if (contentType.startsWith('multipart/form-data')) {
        upload.any()(req, res, next); // invoke multer only for multipart
    } else {
        // Continue with the next middleware if this is not multipart
        next();
  }
}, authMiddleware.headerAuthentication, authMiddleware.checkOrganizations, authMiddleware.setPartyObj, function(
    req,
    res,
    next
) {
    // The API path is the actual path that should be used to access the resource
    // This path contains the query string!!
    req.apiUrl = url.parse(req.url).path.substring(config.proxyPrefix.length);
    tmf.checkPermissions(req, res);
});

/////////////////////////////////////////////////////////////////////
///////////////////////////// NEW PORTAL ////////////////////////////
/////////////////////////////////////////////////////////////////////


// Serve static files from the Angular app from a specific route, e.g., "/angular"
app.use('/', express.static(path.join(__dirname, 'portal/bae-frontend')));

// Handle deep links - serve Angular's index.html for any sub-route under "/angular"
app.get('/*', (req, res) => {
    res.sendFile(path.join(__dirname, 'portal/bae-frontend/index.html'));
});


/////////////////////////////////////////////////////////////////////
/////////////////////////// ERROR HANDLER ///////////////////////////
/////////////////////////////////////////////////////////////////////

app.use(function(err, req, res, next) {
    utils.log(
        logger,
        'fatal',
        req,
        'Unexpected unhandled exception - ' + err.name + ': ' + err.message + '. Stack trace:\n' + err.stack
    );

    const applicationJSON = 'application/json';
    const textHtml = 'text/html';

    switch (req.accepts([applicationJSON, textHtml])) {
        case applicationJSON:
            if (err.code === 'LIMIT_FILE_SIZE') {
                return res.status(413).json({ error: 'File too large' });
            }
            if (err.code === 'LIMIT_FILE_COUNT') {
                return res.status(400).json({ error: 'Too many files' });
            }

            res.status(500);
            res.header('Content-Type', applicationJSON);
            res.json({ error: 'Unexpected error. The error has been notified to the administrators.' });
            res.end();

            break;
        case 'text/html':
            res.status(500);
            res.header('Content-Type', applicationJSON);
            res.json({ error: 'Unexpected error. The error has been notified to the administrators.' });
            res.end();

            break;
        default:
            res.status(406); // Not Accepted
            res.end();
    }
});

/////////////////////////////////////////////////////////////////////
//////////////////////////// START SERVER ///////////////////////////
/////////////////////////////////////////////////////////////////////

logger.info('Business Ecosystem Logic Proxy starting on port ' + PORT);
if (config.https.enabled === true) {

    var options = {
        secureOptions: constants.SSL_OP_NO_SSLv3 | constants.SSL_OP_NO_SSLv2,
        ciphers: [
            "ECDHE-RSA-AES256-SHA384",
            "DHE-RSA-AES256-SHA384",
            "ECDHE-RSA-AES256-SHA256",
            "DHE-RSA-AES256-SHA256",
            "ECDHE-RSA-AES128-SHA256",
            "DHE-RSA-AES128-SHA256",
            "HIGH",
            "!aNULL",
            "!eNULL",
            "!EXPORT",
            "!DES",
            "!RC4",
            "!MD5",
            "!PSK",
            "!SRP",
            "!CAMELLIA"
        ].join(':'),
        honorCipherOrder: true,
        key: fs.readFileSync(config.https.keyFile),
        cert: fs.readFileSync(config.https.certFile),
        ca: fs.readFileSync(config.https.caFile)
    };

    https.createServer(options, function(req,res) {
        app.handle(req, res);
    }).listen(app.get('port'), onlistening);
} else {
    app.listen(app.get('port'), onlistening);
}

function retryAsync(fn, {
  name,
  delayMs = 5000
} = {}) {
  let attempt = 0;

  const run = () => {
    attempt += 1;

    return Promise.resolve()
      .then(fn)
      .then((res) => {
        logger.info(`${name} loaded`);
        return res;
      })
      .catch((err) => {
        // log useful info
        logger.error(`${name} failed (attempt ${attempt}). Retrying...`, err);
        setTimeout(run, delayMs);
      });
  };

  run();
}

async function loadChargingInfo() {
    const axios = require('axios');
    const urldata = config.endpoints.charging;
    const expectedData = ['chargePeriods', 'currencyCodes'];

    const results = await Promise.all(expectedData.map((data) => {
        const uri = url.format({
            protocol: urldata.appSsl ? 'https' : 'http',
            hostname: urldata.host,
            port: urldata.port,
            pathname: `/${urldata.path}/api/assetManagement/${data}/`
        });
        return axios.get(uri);
    }));
    app.locals.chargePeriods = results[0].data.map(cp => `${cp.title}:${cp.value}`);
    app.locals.currencyCodes = results[1].data.map(cc => `${cc.value}:${cc.title}`);
}

function loadStatsInfo() {
    return stats.init(); // must return a Promise
}

function loadOperatorInfo() {
    return operator.initOperator(); // must return a Promise
}


function onlistening() {
    retryAsync(loadChargingInfo, { name: "Charging info", delayMs: 5000 });
    retryAsync(loadStatsInfo,    { name: "Stats info",    delayMs: 5000 });
    retryAsync(loadOperatorInfo, { name: "Operator info", delayMs: 5000 });
}

})();
