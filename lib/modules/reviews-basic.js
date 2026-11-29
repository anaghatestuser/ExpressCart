const ObjectId = require('mongodb').ObjectID;
const badwordsList = require('badwords-list');

// In-flight review submissions keyed by `product|customer`. The duplicate
// check and the insert below run in separate event loop turns, so submissions
// for the same product/customer pair must be serialized: without this lock,
// concurrent requests can all pass the duplicate check before the first
// insert completes and every request stores a duplicate review.
const reviewLocks = new Map();

const createReview = async (req) => {
    const db = req.app.db;
    const productId = ObjectId(req.body.product);
    const customerId = ObjectId(req.session.customerId);
    const lockKey = `${productId.toHexString()}|${customerId.toHexString()}`;

    // Chain this submission behind any in-flight submission for the same
    // product/customer pair so the duplicate check and insert are atomic
    // with respect to concurrent requests.
    const previous = reviewLocks.get(lockKey) || Promise.resolve();
    const submission = previous.catch(() => {}).then(async() => {
        // Check if user has made an existing review
        const existingReview = await db.reviews.countDocuments({
            product: productId,
            customer: customerId
        });
        if(existingReview){
            return {
                error: 'Review already submitted'
            };
        }

        // Check for bad words in review
        const badWordTitle = badwordsList.array.some(r => req.body.title.split(' ').indexOf(r) >= 0);
        const badWordDescription = badwordsList.array.some(r => req.body.description.split(' ').indexOf(r) >= 0);
        if(badWordTitle || badWordDescription){
            return {
                error: 'Review was declined. Please check inputs'
            };
        }

        // Create new review
        const review = {
            product: productId,
            title: req.body.title,
            description: req.body.description,
            rating: req.body.rating,
            customer: customerId,
            date: new Date()
        };

        try{
            const newReview = await db.reviews.insertOne(review);
            return newReview;
        }catch(ex){
            console.log('Create review', ex);
            return {
                error: 'Unable to create review'
            };
        }
    });
    reviewLocks.set(lockKey, submission);
    try{
        return await submission;
    }finally{
        if(reviewLocks.get(lockKey) === submission){
            reviewLocks.delete(lockKey);
        }
    }
};

const getRatingHtml = (rating) => {
    let ratingHtml = '<div class="ratingWrapper"><i data-feather="star" class="rating-fill"></i><i data-feather="star"></i><i data-feather="star"></i><i data-feather="star"></i><i data-feather="star"></i></div>';
    switch(rating){
        case 1:
            ratingHtml = '<div class="ratingWrapper"><i data-feather="star" class="rating-fill"></i><i data-feather="star"></i><i data-feather="star"></i><i data-feather="star"></i><i data-feather="star"></i></div>';
            break;
        case 2:
            ratingHtml = '<div class="ratingWrapper"><i data-feather="star" class="rating-fill"></i><i data-feather="star" class="rating-fill"></i><i data-feather="star"></i><i data-feather="star"></i><i data-feather="star"></i></div>';
            break;
        case 3:
            ratingHtml = '<div class="ratingWrapper"><i data-feather="star" class="rating-fill"></i><i data-feather="star" class="rating-fill"></i><i data-feather="star" class="rating-fill"></i><i data-feather="star"></i><i data-feather="star"></i></div>';
            break;
        case 4:
            ratingHtml = '<div class="ratingWrapper"><i data-feather="star" class="rating-fill"></i><i data-feather="star" class="rating-fill"></i><i data-feather="star" class="rating-fill"></i><i data-feather="star" class="rating-fill"></i><i data-feather="star"></i></div>';
            break;
        case 5:
            ratingHtml = '<div class="ratingWrapper"><i data-feather="star" class="rating-fill"></i><i data-feather="star" class="rating-fill"></i><i data-feather="star" class="rating-fill"></i><i data-feather="star" class="rating-fill"></i><i data-feather="star" class="rating-fill"></i></div>';
            break;
        default:
            ratingHtml = '<div class="ratingWrapper"><i data-feather="star"></i><i data-feather="star"></i><i data-feather="star"></i><i data-feather="star"></i><i data-feather="star"></i></div>';
    }
    return ratingHtml;
};

module.exports = {
    createReview,
    getRatingHtml
};
