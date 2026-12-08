const ObjectId = require('mongodb').ObjectID;
const _ = require('lodash');

const restrictedRoutes = [
    { route: '/admin/product/new', response: 'redirect' },
    { route: '/admin/product/insert', response: 'redirect' },
    { route: '/admin/product/edit/:id', response: 'redirect' },
    { route: '/admin/product/update', response: 'redirect' },
    { route: '/admin/product/delete/:id', response: 'redirect' },
    { route: '/admin/product/publishedState', response: 'json' },
    { route: '/admin/product/setasmainimage', response: 'json' },
    { route: '/admin/product/deleteimage', response: 'json' },
    { route: '/admin/product/removeoption', response: 'json' },
    { route: '/admin/order/updateorder', response: 'json' },
    { route: '/admin/settings/update', response: 'json' },
    { route: '/admin/settings/pages/new', response: 'redirect' },
    { route: '/admin/settings/pages/edit/:page', response: 'redirect' },
    { route: '/admin/settings/pages', response: 'json' },
    { route: '/admin/settings/page/delete/:page', response: 'json' },
    { route: '/admin/settings/menu/new', response: 'json' },
    { route: '/admin/settings/menu/update', response: 'json' },
    { route: '/admin/settings/menu/delete', response: 'json' },
    { route: '/admin/settings/menu/saveOrder', response: 'json' },
    { route: '/admin/file/upload', response: 'json' },
    { route: '/admin/customer/update', response: 'json' },
    { route: '/admin/customer', response: 'json' }
];

const restrict = (req, res, next) => {
    checkLogin(req, res, next);
};

const checkLogin = async (req, res, next) => {
    const db = req.app.db;
    // if not protecting we check for public pages and don't checkLogin
    if(req.session.needsSetup === true){
        res.redirect('/admin/setup');
        return;
    }

    // If API key, check for a user
    if(req.headers.apikey){
        try{
            const user = await db.users.findOne({
                apiKey: ObjectId(req.headers.apikey),
                isAdmin: true
            });
            if(!user){
                res.status(400).json({ message: 'Access denied' });
                return;
            }
            // Set API authenticated in the req
            req.apiAuthenticated = true;
            next();
            return;
        }catch(ex){
            res.status(400).json({ message: 'Access denied' });
            return;
        }
    }

    if(req.session.user){
        // Re-validate the session principal against the database on every
        // request so a deleted or demoted user loses access immediately
        // rather than when the session expires
        let user = null;
        try{
            if(ObjectId.isValid(req.session.userId)){
                user = await db.users.findOne({ _id: ObjectId(req.session.userId) });
            }
        }catch(ex){
            user = null;
        }
        if(!user){
            // Session principal no longer exists; clear the auth session and
            // force re-authentication
            req.session.user = null;
            req.session.usersName = null;
            req.session.userId = null;
            req.session.isAdmin = null;
            res.redirect('/admin/login');
            return;
        }
        // Refresh the role from the database so an admin demotion takes
        // effect on the next request (fail closed if the field is missing)
        req.session.isAdmin = user.isAdmin === true;
        next();
        return;
    }
    res.redirect('/admin/login');
};

// Middleware to check for admin access for certain route.
// Every route wired with this middleware is admin-only, so access fails
// closed: only an admin session or an API-key authenticated request
// (already verified as an admin in checkLogin) is allowed through.
const checkAccess = (req, res, next) => {
    if(req.session.isAdmin === true || req.apiAuthenticated === true){
        next();
        return;
    }

    // The user is not an admin. Keep the per-route denial style for listed
    // routes and default to a redirect for any other route.
    const routeCheck = _.find(restrictedRoutes, { route: req.route.path });
    if(routeCheck && routeCheck.response === 'json'){
        res.status(400).json({ message: 'Unauthorised. Please refer to administrator.' });
        return;
    }
    req.session.message = 'Unauthorised. Please refer to administrator.';
    req.session.messageType = 'danger';
    res.redirect('/admin');
};

module.exports = {
    restrict,
    checkLogin,
    checkAccess
};
