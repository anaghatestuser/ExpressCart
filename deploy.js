const { minify } = require('uglify-es');
const cleanCss = require('clean-css');
const globby = require('globby');
const colors = require('colors');
const { render } = require('less');
const fs = require('fs');
const path = require('path');

// The less and uglify parsers recurse per nesting level (and less expands
// nested selectors combinatorially), so a crafted asset can exhaust the
// stack or heap. Bound what we feed them so one bad file cannot abort the
// whole deploy.
const maxAssetSize = 512 * 1024; // bytes
const maxNestingDepth = 100; // {}, () and [] nesting
const maxSelectorCombinations = 1000; // expanded less selector combinations

// Reads an asset, throwing when it is too complex to process safely.
const readAsset = (file, isLess) => {
    const stat = fs.lstatSync(file);
    if(!stat.isFile() || stat.size > maxAssetSize){
        throw new Error(`file too large or not a regular file (${stat.size} bytes)`);
    }
    const source = fs.readFileSync(file, 'utf-8');
    // Imported content would bypass these checks; @plugin executes code
    if(isLess && /@(import|plugin)\b/.test(source)){
        throw new Error('@import/@plugin directives are not allowed');
    }
    let depth = 0;
    let maxDepth = 0;
    let selectors = 1;
    let maxSelectors = 1;
    const stack = [];
    let headerCommas = 0;
    let headerParens = 0;
    for(const ch of source){
        if(ch === '{' || ch === '(' || ch === '['){
            depth++;
            if(ch === '('){
                headerParens++;
            }
            if(depth > maxDepth){
                maxDepth = depth;
            }
        }else if(ch === '}' || ch === ')' || ch === ']'){
            if(depth > 0){
                depth--;
            }
            if(ch === ')' && headerParens > 0){
                headerParens--;
            }
        }else if(ch === ',' && headerParens === 0){
            headerCommas++;
        }
        if(ch === '{'){
            stack.push(selectors);
            selectors *= (headerCommas + 1);
            if(selectors > maxSelectors){
                maxSelectors = selectors;
            }
            headerCommas = 0;
        }else if(ch === '}'){
            selectors = stack.length > 0 ? stack.pop() : 1;
            headerCommas = 0;
        }else if(ch === ';'){
            headerCommas = 0;
            headerParens = 0;
        }
    }
    if(maxDepth > maxNestingDepth){
        throw new Error(`nesting too deep (${maxDepth} levels)`);
    }
    if(isLess && maxSelectors > maxSelectorCombinations){
        throw new Error(`too many selector combinations (${maxSelectors})`);
    }
    return source;
};

const compressJS = async () => {
    const publicFiles = globby.sync([
        'public/javascripts/*.js',
        '!public/javascripts/*.min.js'
    ], { nosort: true, followSymbolicLinks: false });

    // Public JS
    publicFiles.forEach(async(file) => {
        try{
            const minified = await minify(readAsset(file, false));
            if(minified.error){
                throw minified.error;
            }
            const parseFilePath = path.parse(file);
            fs.writeFileSync(`${parseFilePath.dir}/${parseFilePath.name}.min.js`, minified.code);
        }catch(err){
            console.log(colors.red(`Skipping ${file}: ${err.message}`));
        }
    });

    const themeFiles = globby.sync([
        'views/themes/**/*.js',
        '!views/themes/**/*.min.js'
    ], { nosort: true, followSymbolicLinks: false });

    // Theme JS
    themeFiles.forEach(async(file) => {
        try{
            const minified = await minify(readAsset(file, false));
            if(minified.error){
                throw minified.error;
            }
            const parseFilePath = path.parse(file);
            fs.writeFileSync(`${parseFilePath.dir}/${parseFilePath.name}.min.js`, minified.code);
        }catch(err){
            console.log(colors.red(`Skipping ${file}: ${err.message}`));
        }
    });
};

const compressCss = async () => {
    const publicOutputPath = path.join('public', 'stylesheets');
    const themeOutputPath = path.join('views', 'themes');
    const publicFiles = globby.sync([
        'public/stylesheets/less/*.less'
    ], { nosort: true, followSymbolicLinks: false });

    publicFiles.forEach(async(file) => {
        const parseFilePath = path.parse(file);
        // Process the less
        const less = await render(fs.readFileSync(file, 'utf-8'), {});

        // Write less style
        fs.writeFileSync(`${publicOutputPath}/${parseFilePath.name}.css`, less.css);

        // Minify css
        const minified = await new cleanCss({}).minify(less.css).styles;

        // Write minified css
        fs.writeFileSync(`${publicOutputPath}/${parseFilePath.name}.min.css`, minified);
    });

    const themeFiles = globby.sync([
        'views/themes/*.less'
    ], { nosort: true, followSymbolicLinks: false });
    themeFiles.forEach(async(file) => {
        const parseFilePath = path.parse(file);
        // Process the less
        const less = await render(fs.readFileSync(file, 'utf-8'), {});

        // Write less style
        fs.writeFileSync(`${themeOutputPath}/${parseFilePath.name}.css`, less.css);

        // Minify css
        const minified = await new cleanCss({}).minify(less.css).styles;

        // Write minified css
        fs.writeFileSync(`${themeOutputPath}/${parseFilePath.name}.min.css`, minified);
    });
};

const run = async () => {
    await compressJS();
    await compressCss();
    console.log(colors.green('Complete!'));
};

// Run the deploy tasks
run();
