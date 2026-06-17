
// THIS FILE RUNS ON THE SERVER (NODE.JS), NOT THE BROWSER
// You must deploy this via CLI: firebase deploy --only functions

import * as functions from "firebase-functions";
import * as admin from "firebase-admin";
import { GoogleGenAI } from "@google/genai";

// Initialize Admin SDK
if (admin.apps.length === 0) {
  admin.initializeApp();
}

const db = admin.firestore();

// --- HELPERS ---
const calculateItemPrice = (itemData: any, portionSize: string) => {
    if (portionSize === 'Junior' && itemData.juniorPrice) {
        return itemData.juniorPrice;
    }
    return itemData.price || 0;
};

const validateString = (str: any, maxLength = 100) => {
    if (typeof str !== 'string') return false;
    return str.length <= maxLength;
};

// 1. SECURE AI PROXY
export const getMealInsights = functions.https.onCall(async (request) => {
  if (!request.auth) throw new functions.https.HttpsError('unauthenticated', 'User must be logged in');
  const { mealName } = request.data;
  
  if (!mealName || typeof mealName !== 'string' || mealName.length > 50) {
      return { text: "Yummy and nutritious!" };
  }

  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const model = ai.models.getGenerativeModel({ model: "gemini-3-flash-preview" });

  try {
      const result = await model.generateContent({
          contents: `Provide a short 1-sentence "Kid-Friendly Power Fact" about this meal: "${mealName}". Focus on how it helps their body. Keep it under 15 words.`
      });
      return { text: result.response.text };
  } catch (e) {
      return { text: "Packed with power!" };
  }
});

// 2. SECURE ORDER CREATION
export const createOrder = functions.https.onCall(async (request) => {
  if (!request.auth) throw new functions.https.HttpsError('unauthenticated', 'User must be logged in');
  
  const callerUid = request.auth.uid;
  const { studentId, date, entreeId, sideIds = [], drinkId, notes, targetUserId, initialStatus } = request.data;

  // Validation
  if (!validateString(studentId, 50)) throw new functions.https.HttpsError('invalid-argument', 'Invalid Student ID');
  if (!validateString(date, 10)) throw new functions.https.HttpsError('invalid-argument', 'Invalid Date');
  if (notes && !validateString(notes, 500)) throw new functions.https.HttpsError('invalid-argument', 'Notes too long');

  // Target User Logic
  let userId = callerUid;
  if (targetUserId && targetUserId !== callerUid) {
      const callerDoc = await db.collection('users').doc(callerUid).get();
      const role = callerDoc.data()?.role;
      if (role === 'ADMIN' || role === 'SUPER_ADMIN') {
          userId = targetUserId;
      } else {
          throw new functions.https.HttpsError('permission-denied', 'Only Admins can order for others');
      }
  }

  return db.runTransaction(async (transaction) => {
      const userRef = db.collection('users').doc(userId);
      const userDoc = await transaction.get(userRef);
      if (!userDoc.exists) throw new functions.https.HttpsError('not-found', 'User not found');
      
      const userData = userDoc.data();
      const student = userData?.students?.find((s: any) => s.id === studentId);
      if (!student) throw new functions.https.HttpsError('failed-precondition', 'Student not found');

      const itemIds = [entreeId, ...sideIds, drinkId].filter(Boolean);
      if (itemIds.length === 0) throw new functions.https.HttpsError('invalid-argument', 'Order is empty');

      let calculatedTotal = 0;
      for (const id of itemIds) {
          if(typeof id !== 'string') continue;
          const itemRef = db.collection('menu_items').doc(id);
          const itemDoc = await transaction.get(itemRef);
          if (!itemDoc.exists) throw new functions.https.HttpsError('not-found', `Item ${id} not found`);
          calculatedTotal += calculateItemPrice(itemDoc.data(), student.portionSize);
      }

      const orderId = db.collection('orders').doc().id;
      const orderRef = db.collection('orders').doc(orderId);
      
      const status = initialStatus === 'confirmed' ? 'confirmed' : 'pending';

      transaction.set(orderRef, {
          id: orderId,
          studentId,
          schoolId: student.schoolId,
          userId: userId,
          date,
          createdAt: new Date().toISOString(),
          entreeId,
          sideIds,
          drinkId,
          status: status, 
          totalPrice: calculatedTotal,
          portionSize: student.portionSize,
          notes: notes || '',
          createdBy: callerUid
      });

      let newBalance = userData?.creditBalance || 0;
      if (status === 'confirmed') {
          newBalance = newBalance - calculatedTotal;
          transaction.update(userRef, { creditBalance: newBalance });
          
          const txnRef = db.collection('transactions').doc();
          transaction.set(txnRef, {
              id: txnRef.id,
              date: new Date().toISOString(),
              type: 'ORDER_PAYMENT',
              amount: -calculatedTotal,
              userId: userId,
              userName: userData?.name,
              description: `Order for ${student.name} on ${date}`,
              orderId: orderId,
              performedBy: 'System'
          });
      }

      return { orderId, totalPrice: calculatedTotal, newBalance, status };
  });
});

// 3. SECURE BATCH CONFIRMATION
export const confirmBatchOrders = functions.https.onCall(async (request) => {
    if (!request.auth) throw new functions.https.HttpsError('unauthenticated', 'User must be logged in');
    
    const userId = request.auth.uid;
    const { orderIds, useCredit } = request.data; 

    if (!orderIds || !Array.isArray(orderIds) || orderIds.length === 0) {
        throw new functions.https.HttpsError('invalid-argument', 'No orders provided');
    }

    return db.runTransaction(async (transaction) => {
        const userRef = db.collection('users').doc(userId);
        const userDoc = await transaction.get(userRef);
        if (!userDoc.exists) throw new functions.https.HttpsError('not-found', 'User not found');
        const userData = userDoc.data();

        let totalAmountToPay = 0;
        let ordersToUpdate: any[] = [];

        for (const orderId of orderIds) {
            const orderRef = db.collection('orders').doc(orderId);
            const orderDoc = await transaction.get(orderRef);
            
            if (!orderDoc.exists) throw new functions.https.HttpsError('not-found', `Order ${orderId} not found`);
            const orderData = orderDoc.data();

            if (orderData?.userId !== userId) {
                throw new functions.https.HttpsError('permission-denied', `User does not own order ${orderId}`);
            }

            if (orderData?.status === 'pending') {
                totalAmountToPay += (orderData.totalPrice || 0);
                ordersToUpdate.push({ ref: orderRef, id: orderId, price: orderData.totalPrice });
            }
        }

        if (totalAmountToPay === 0) return { success: true, message: "Nothing to pay" };

        let walletDeduction = 0;
        if (useCredit) {
            const currentBalance = userData?.creditBalance || 0;
            walletDeduction = Math.min(currentBalance, totalAmountToPay);
            transaction.update(userRef, { creditBalance: currentBalance - walletDeduction });
        }

        ordersToUpdate.forEach(o => {
            transaction.update(o.ref, { status: 'confirmed' });
        });

        const txnRef = db.collection('transactions').doc();
        transaction.set(txnRef, {
            id: txnRef.id,
            date: new Date().toISOString(),
            type: 'ORDER_PAYMENT',
            amount: -totalAmountToPay, 
            userId: userId,
            userName: userData?.name,
            description: `Checkout: ${ordersToUpdate.length} orders confirmed`,
            performedBy: 'System',
            walletApplied: walletDeduction
        });

        return { success: true, ordersConfirmed: ordersToUpdate.length, totalPaid: totalAmountToPay };
    });
});

// 4. SECURE ORDER CANCELLATION (Refunds)
export const cancelOrder = functions.https.onCall(async (request) => {
    if (!request.auth) throw new functions.https.HttpsError('unauthenticated', 'User must be logged in');
    
    const callerUid = request.auth.uid;
    const { orderId } = request.data;

    return db.runTransaction(async (transaction) => {
        const orderRef = db.collection('orders').doc(orderId);
        const orderDoc = await transaction.get(orderRef);
        
        if (!orderDoc.exists) throw new functions.https.HttpsError('not-found', 'Order not found');
        const orderData = orderDoc.data();

        // Check Permission
        if (orderData?.userId !== callerUid) {
             // Allow Admins to cancel anyone's order
             const callerUser = await transaction.get(db.collection('users').doc(callerUid));
             const role = callerUser.data()?.role;
             if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
                 throw new functions.https.HttpsError('permission-denied', 'Not your order');
             }
        }

        if (orderData?.status === 'cancelled') {
            return { success: true, message: "Already cancelled" };
        }

        // Calculate Refund
        let refundAmount = 0;
        if (orderData?.status === 'confirmed') {
            const todayStr = new Date().toISOString().split('T')[0];
            // Rule: 50% Refund if cancelling on/after the day of meal (simplified)
            // Ideally: Full refund if future, 50% if today. 
            // Stick to strict "Future = Refund" logic? 
            // App implementation said: isRefundableDate = orderToCancel.date >= todayStr; -> 50% refund.
            // Let's implement that exactly.
            if (orderData.date >= todayStr) {
                refundAmount = (orderData.totalPrice || 0) * 0.5;
            }
        }

        // Update Order
        transaction.update(orderRef, { status: 'cancelled' });

        // Issue Refund
        if (refundAmount > 0) {
            const userRef = db.collection('users').doc(orderData?.userId);
            const userDoc = await transaction.get(userRef);
            const currentBalance = userDoc.data()?.creditBalance || 0;
            
            transaction.update(userRef, { creditBalance: currentBalance + refundAmount });

            // Audit
            const txnRef = db.collection('transactions').doc();
            transaction.set(txnRef, {
                id: txnRef.id,
                date: new Date().toISOString(),
                type: 'REFUND',
                amount: refundAmount,
                userId: orderData?.userId,
                userName: userDoc.data()?.name,
                description: `50% Refund for cancelled order on ${orderData.date}`,
                orderId: orderId,
                performedBy: callerUid === orderData?.userId ? 'User' : 'Admin'
            });
        }

        return { success: true, refundAmount };
    });
});

// 5. BULK ORDERS
export const createBulkOrder = functions.https.onCall(async (request) => {
    return { success: true }; // Placeholder
});
