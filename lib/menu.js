const _ = require('lodash');

const getMenu = (db) => {
    return db.menu.findOne({});
};

// Ensures a menu link is safe to render in a href attribute.
// Only relative links and absolute http(s) URLs are permitted so
// script-executing schemes (eg: javascript:) cannot be persisted.
const validMenuLink = (link) => {
    if(typeof link !== 'string' || link.trim() === ''){
        return false;
    }
    // Protocol-relative URLs navigate off-site
    if(link.trim().startsWith('//')){
        return false;
    }
    // Parse like a browser (strips tabs/newlines, resolves relatives)
    // so disguised schemes are detected
    let url;
    try{
        url = new URL(link, 'http://localhost');
    }catch(ex){
        return false;
    }
    return url.protocol === 'http:' || url.protocol === 'https:';
};

// creates a new menu item
const newMenu = (req) => {
    const db = req.app.db;
    if(!validMenuLink(req.body.navLink)){
        return Promise.resolve(false);
    }
    return getMenu(db)
    .then((menu) => {
        // if no menu present
        if(!menu){
            menu = {};
            menu.items = [];
        }
        const newNav = {
            title: req.body.navMenu,
            link: req.body.navLink,
            order: Object.keys(menu.items).length + 1
        };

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
        // Validate the menu item index before removing anything
        if(!menu || !menu.items || !/^\d+$/.test(String(menuIndex)) || parseInt(menuIndex, 10) >= menu.items.length){
            return false;
        }
        // Remove menu item
        menu.items.splice(parseInt(menuIndex, 10), 1);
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
    if(!validMenuLink(req.body.navLink)){
        return Promise.resolve(false);
    }
    return getMenu(db)
    .then((menu) => {
        // find menu item and update it
        const menuIndex = _.findIndex(menu.items, ['title', req.body.navId]);
        menu.items[menuIndex].title = req.body.navMenu;
        menu.items[menuIndex].link = req.body.navLink;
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
