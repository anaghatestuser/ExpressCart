const express = require('express');
const { indexOrders } = require('../indexing');
const { getId, sendEmail, getEmailTemplate } = require('../common');
const { getPaymentConfig } = require('../config');
const router = express.Router();
const axios = require('axios').default;

router.get('/checkout_cancel', (req, res, next) => {
    // return to checkout for adjustment or repayment
    res.redirect('/checkout');
});

router.get('/checkout_return', async (req, res, next) => {
  const db = req.app.db;
  const config = req.app.config;
  const blockonomicsConfig = getPaymentConfig('blockonomics');

  // The callback query params (status/value/txid) are attacker-controlled,
  // so they are never trusted for the payment decision. Only the address is
  // used, and only to locate the pending order it belongs to.
  const address = typeof req.query.addr === 'string' ? req.query.addr : 'na';

  const order = await db.orders.findOne({ orderPaymentId: address });
  if(!order){
    res.status(200).json({ err: 'Order not found' });
    console.info('Order not found blockonomics', address);
    return;
  }

  // Verify the payment server-side against the Blockonomics API: sum the
  // incoming transactions to the order address which reached final (2+)
  // confirmations. Nothing supplied by the caller influences this result.
  let confirmedSats = 0;
  let paymentTxid = '';
  try{
      const response = await axios.get(`${blockonomicsConfig.hostUrl}/api/address`, {
          params: { addr: address },
          timeout: 10000
      });
      const txs = (response.data && Array.isArray(response.data.txs)) ? response.data.txs : [];
      let largestTx = 0;
      txs.forEach((tx) => {
          const txValue = Number(tx.result);
          const txConfirmations = Number(tx.confirmations);
          // only count confirmed incoming transactions
          if(txValue > 0 && txConfirmations >= 2){
              confirmedSats += txValue;
              if(txValue > largestTx){
                  largestTx = txValue;
                  paymentTxid = tx.txid;
              }
          }
      });
  }catch(ex){
      console.info('Error verifying payment with blockonomics', ex.message);
      res.status(200).json({ err: 'Error verifying payment' });
      return;
  }

  const expectedSats = Math.round(order.orderExpectedBtc * 1e8);
  if(expectedSats > 0 && confirmedSats >= expectedSats){
    // payment verified with blockonomics, update the order as paid
    const amount = confirmedSats / 1e8;
    try{
        await db.orders.updateOne({
            _id: order._id },
            { $set: { orderStatus: 'Paid', orderReceivedBtc: amount, orderBlockonomicsTxid: paymentTxid }
        }, { multi: false });
        // if approved, send email etc
                // set payment results for email
        const paymentResults = {
            message: 'Your payment was successfully completed',
            messageType: 'success',
            paymentEmailAddr: order.orderEmail,
            paymentApproved: true,
            paymentDetails: `<p><strong>Order ID: </strong>${order._id}</p><p><strong>Transaction ID: </strong>${order.orderPaymentId}</p>`
        };

        // send the email with the response
        // TODO: Should fix this to properly handle result
        sendEmail(req.session.paymentEmailAddr, `Your payment with ${config.cartTitle}`, getEmailTemplate(paymentResults));
        res.status(200).json({ err: '' });
    }catch(ex){
        console.info('Error updating status success blockonomics', ex);
        res.status(200).json({ err: 'Error updating status' });
    }
    return;
  }

  // payment is missing, unconfirmed or underpaid: leave the order Pending,
  // blockonomics will call back again on further confirmations
  res.status(200).json({ err: 'Payment not final' });
  console.info('Payment not final blockonomics', address);
});

router.post('/checkout_action', (req, res, next) => {
  const blockonomicsConfig = getPaymentConfig('blockonomics');
  const config = req.app.config;
  const db = req.app.db;
  const blockonomicsParams = {};
  // get current rate
  axios
  .get(blockonomicsConfig.hostUrl + blockonomicsConfig.priceApi + config.currencyISO)
  .then((response) => {
    blockonomicsParams.expectedBtc = Math.round(req.session.totalCartAmount / response.data.price * Math.pow(10, 8)) / Math.pow(10, 8);
    // get new address
    axios
      .post(blockonomicsConfig.hostUrl + blockonomicsConfig.newAddressApi, {}, { headers: { 'Content-Type': 'application/json', 'User-Agent': 'blockonomics', Accept: 'application/json', Authorization: `Bearer ${blockonomicsConfig.apiKey}` } })
      .then((response) => {
          blockonomicsParams.address = response.data.address;
          blockonomicsParams.timestamp = Math.floor(new Date() / 1000);
          // create order with status Pending and save ref

            const orderDoc = {
                orderPaymentId: blockonomicsParams.address,
                orderPaymentGateway: 'Blockonomics',
                orderExpectedBtc: blockonomicsParams.expectedBtc,
                orderTotal: req.session.totalCartAmount,
                orderShipping: req.session.totalCartShipping,
                orderItemCount: req.session.totalCartItems,
                orderProductCount: req.session.totalCartProducts,
                orderCustomer: getId(req.session.customerId),
                orderEmail: req.session.customerEmail,
                orderCompany: req.session.customerCompany,
                orderFirstname: req.session.customerFirstname,
                orderLastname: req.session.customerLastname,
                orderAddr1: req.session.customerAddress1,
                orderAddr2: req.session.customerAddress2,
                orderCountry: req.session.customerCountry,
                orderState: req.session.customerState,
                orderPostcode: req.session.customerPostcode,
                orderPhoneNumber: req.session.customerPhone,
                orderComment: req.session.orderComment,
                orderStatus: 'Pending',
                orderDate: new Date(),
                orderProducts: req.session.cart,
                orderType: 'Single'
            };
            db.orders.insertOne(orderDoc, (err, newDoc) => {
                if(err){
                    console.info(err.stack);
                }
                // get the new ID
                const newId = newDoc.insertedId;
                // add to lunr index
                indexOrders(req.app)
                .then(() => {
                    // set the order ID in the session, to link to it from blockonomics payment page
                    blockonomicsParams.pendingOrderId = newId;
                    req.session.blockonomicsParams = blockonomicsParams;
                    res.redirect('/blockonomics_payment');
              });
            });
      });
  });
});

module.exports = router;
