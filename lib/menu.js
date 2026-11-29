const _ = require('lodash');
const { sanitize } = require('./common');

const getMenu = (db) => {
    return db.menu.findOne({});
};

// Validates and cleans a menu item's title and link.
// The title is plain text (any HTML is stripped) and the link must be an
// on-site path or an absolute http(s) URL, so a stored menu item can never
// carry markup or a script-bearing URL scheme (eg. javascript:) into the
// rendered menu. Returns null when either value is unusable.
const cleanMenuItem = (title, link) => {
    if(typeof title !== 'string' || typeof link !== 'string'){
        return null;
    }
    const cleanTitle = sanitize(title).trim();
    const cleanLink = link.trim();
    if(cleanTitle === '' || !/^(\/|https?:\/\/)/i.test(cleanLink)){
        return null;
    }
    return { title: cleanTitle, link: cleanLink };
};

// creates a new menu item
const newMenu = (req) => {
    const db = req.app.db;
    return getMenu(db)
    .then((menu) => {
        // if no menu present
        if(!menu){
            menu = {};
            menu.items = [];
        }
        const newNav = cleanMenuItem(req.body.navMenu, req.body.navLink);
        if(!newNav){
            return false;
        }
        newNav.order = Object.keys(menu.items).length + 1;

        menu.items.push(newNav);
        return db.menu.updateOne({}, { $set: { items: menu.items } }, { upsert: true })
        .then(() => {
            return true;
        });
    })
    .catch((err) => {
        console.log('Error creating new menu', err);
        return false;
    });
};

// delete a menu item
const deleteMenu = (req, menuIndex) => {
    const db = req.app.db;
    return getMenu(db)
    .then((menu) => {
        // Remove menu item
        menu.items.splice(menuIndex, 1);
        return db.menu.updateOne({}, { $set: { items: menu.items } }, { upsert: true })
        .then(() => {
            return true;
        });
    })
    .catch(() => {
        return false;
    });
};

// updates and existing menu item
const updateMenu = (req) => {
    const db = req.app.db;
    return getMenu(db)
    .then((menu) => {
        const updateNav = cleanMenuItem(req.body.navMenu, req.body.navLink);
        if(!updateNav){
            return false;
        }
        // find menu item and update it
        const menuIndex = _.findIndex(menu.items, ['title', req.body.navId]);
        menu.items[menuIndex].title = updateNav.title;
        menu.items[menuIndex].link = updateNav.link;
        return db.menu.updateOne({}, { $set: { items: menu.items } }, { upsert: true })
        .then(() => {
            return true;
        });
    })
    .catch(() => {
        return false;
    });
};

const sortMenu = (menu) => {
    if(menu && menu.items){
        menu.items = _.sortBy(menu.items, 'order');
        return menu;
    }
    return {};
};

// orders the menu
const orderMenu = (req, res) => {
    const db = req.app.db;
    return getMenu(db)
    .then((menu) => {
        const menuOrder = req.body['order[]'];
        // update the order
        for(let i = 0; i < menuOrder.length; i++){
            _.find(menu.items, ['title', menuOrder[i]]).order = i;
        }
        return db.menu.updateOne({}, { $set: { items: menu.items } }, { upsert: true })
        .then(() => {
            return true;
        });
    })
    .catch(() => {
        return false;
    });
};

module.exports = {
    getMenu,
    newMenu,
    deleteMenu,
    updateMenu,
    sortMenu,
    orderMenu
};
