import React, { useState, useEffect } from 'react';
import { loadStripe, Stripe as StripeJS } from '@stripe/stripe-js';
import {
  Elements,
  CardElement,
  useStripe,
  useElements,
} from '@stripe/react-stripe-js';
import { getStripePromise, stripeService } from '../services/stripeService';

interface StripePaymentModalProps {
  amount: number;
  orderIds: string[];
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

// Inner Component that uses Stripe React Hooks
const CheckoutForm: React.FC<{
  amount: number;
  orderIds: string[];
  onSuccess: () => void;
  onClose: () => void;
  isMock: boolean;
  clientSecret: string;
}> = ({ amount, orderIds, onSuccess, onClose, isMock, clientSecret }) => {
  const stripe = useStripe();
  const elements = useElements();
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  // Simulated Fields for Mock Mode
  const [mockCardNum, setMockCardNum] = useState('');
  const [mockExpiry, setMockExpiry] = useState('');
  const [mockCVC, setMockCVC] = useState('');
  const [mockZIP, setMockZIP] = useState('');
  const [cardBrand, setCardBrand] = useState<'visa' | 'mastercard' | 'amex' | 'generic'>('generic');

  // Parse card brand on typing
  useEffect(() => {
    const clean = mockCardNum.replace(/\s+/g, '');
    if (clean.startsWith('4')) setCardBrand('visa');
    else if (clean.startsWith('5')) setCardBrand('mastercard');
    else if (clean.startsWith('3')) setCardBrand('amex');
    else setCardBrand('generic');
  }, [mockCardNum]);

  // Format Card Number (adds spaces every 4 digits)
  const handleCardNumChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let value = e.target.value.replace(/\D/g, '');
    if (value.length > 16) value = value.slice(0, 16);
    const matches = value.match(/\d{4,16}/g);
    const match = (matches && matches[0]) || '';
    const parts = [];

    for (let i = 0, len = match.length; i < len; i += 4) {
      parts.push(match.substring(i, i + 4));
    }

    if (parts.length > 0) {
      setMockCardNum(parts.join(' '));
    } else {
      setMockCardNum(value);
    }
  };

  // Format Expiry (MM/YY)
  const handleExpiryChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let value = e.target.value.replace(/\D/g, '');
    if (value.length > 4) value = value.slice(0, 4);
    if (value.length > 2) {
      setMockExpiry(`${value.slice(0, 2)}/${value.slice(2)}`);
    } else {
      setMockExpiry(value);
    }
  };

  // Format CVC (max 4 digits)
  const handleCVCChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value.replace(/\D/g, '');
    setMockCVC(value.slice(0, 4));
  };

  // Format ZIP
  const handleZIPChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value.replace(/[^a-zA-Z0-9]/g, '');
    setMockZIP(value.slice(0, 6).toUpperCase());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsProcessing(true);
    setError('');

    if (isMock) {
      // Input Valdiation
      const cleanCard = mockCardNum.replace(/\s+/g, '');
      if (cleanCard.length < 15) {
        setError('Please enter a valid credit card number.');
        setIsProcessing(false);
        return;
      }
      if (mockExpiry.length < 5) {
        setError('Please enter a valid expiration date (MM/YY).');
        setIsProcessing(false);
        return;
      }
      const [m, y] = mockExpiry.split('/');
      const month = parseInt(m, 10);
      if (!month || month < 1 || month > 12) {
        setError('Expiration month must be between 01 and 12.');
        setIsProcessing(false);
        return;
      }
      if (mockCVC.length < 3) {
        setError('Please enter a valid CVC / security code.');
        setIsProcessing(false);
        return;
      }
      if (!mockZIP) {
        setError('Please enter your billing Postal/ZIP code.');
        setIsProcessing(false);
        return;
      }

      // Simulate Stripe API confirming transaction
      console.log("[Simulation] Confirming payment with mock secret", clientSecret);
      await new Promise(resolve => setTimeout(resolve, 2200));

      setSuccess(true);
      setIsProcessing(false);
      setTimeout(() => {
        onSuccess();
      }, 1500);

    } else {
      // Real Stripe flow
      if (!stripe || !elements) {
        setError('Stripe has not initialized correctly. Please try again.');
        setIsProcessing(false);
        return;
      }

      const cardElement = elements.getElement(CardElement);
      if (!cardElement) {
        setError('Stripe element form missing.');
        setIsProcessing(false);
        return;
      }

      try {
        const result = await stripe.confirmCardPayment(clientSecret, {
          payment_method: {
            card: cardElement,
            billing_details: {
              address: {
                postal_code: mockZIP || undefined
              }
            }
          },
        });

        if (result.error) {
          setError(result.error.message || 'Payment was refused by Stripe.');
          setIsProcessing(false);
        } else {
          if (result.paymentIntent?.status === 'succeeded') {
            setSuccess(true);
            setIsProcessing(false);
            setTimeout(() => {
              onSuccess();
            }, 1500);
          } else {
            setError('Payment status: ' + (result.paymentIntent?.status || 'Unknown'));
            setIsProcessing(false);
          }
        }
      } catch (err: any) {
        setError(err.message || 'Unexpected secure payment failure.');
        setIsProcessing(false);
      }
    }
  };

  return (
    <form onSubmit={handleSubmit} className="p-6 md:p-8 flex flex-col gap-6" id="stripe-checkout-form">
      {success ? (
        <div className="flex flex-col items-center justify-center py-12 text-center animate-in fade-in zoom-in-95" id="stripe-success-view">
          <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mb-6 shadow-md">
            <svg className="w-8 h-8 stroke-current" fill="none" viewBox="0 0 24 24" strokeWidth="3">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h3 className="text-2xl font-black text-stone-800 uppercase tracking-tight mb-2">Payment Approved!</h3>
          <p className="text-stone-500 font-medium text-sm max-w-sm">
            Thank you! Your orders are confirmed and being scheduled in the kitchen.
          </p>
        </div>
      ) : (
        <>
          {/* Header */}
          <div className="flex justify-between items-start">
            <div>
              <p className="text-[10px] font-black text-orange-500 uppercase tracking-widest mb-1">Secure Payment Integration</p>
              <h2 className="text-2xl font-black text-stone-800 leading-none">Checkout Securely</h2>
            </div>
            <button
              onClick={onClose}
              type="button"
              className="text-stone-400 hover:text-stone-600 transition-colors p-2 rounded-full hover:bg-stone-50"
              id="close-payment-btn"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Amount Box */}
          <div className="bg-stone-50 rounded-2xl p-4 flex justify-between items-center border border-stone-100">
            <div>
              <span className="text-xs text-stone-400 font-black uppercase tracking-wider">Cater Tots lunch program</span>
              <p className="text-sm font-bold text-stone-500 mt-0.5">{orderIds.length} lunches ordered</p>
            </div>
            <div className="text-right">
              <span className="text-xs text-stone-400 font-black uppercase tracking-wider">Total</span>
              <p className="text-2xl font-black text-stone-800 font-display">${amount.toFixed(2)}</p>
            </div>
          </div>

          {/* Card Graphic View */}
          <div className="relative h-44 w-full bg-gradient-to-br from-stone-800 to-stone-900 rounded-3xl p-6 text-white overflow-hidden shadow-xl shadow-stone-800/10 flex flex-col justify-between">
            <div className="absolute top-0 right-0 w-32 h-32 bg-orange-500/10 rounded-full blur-2xl"></div>
            <div className="absolute bottom-0 left-0 w-32 h-32 bg-emerald-500/10 rounded-full blur-2xl"></div>
            
            <div className="flex justify-between items-center z-10">
              <span className="text-xs font-black uppercase tracking-widest opacity-80">Cater Tots Card</span>
              {cardBrand === 'visa' && <span className="font-italic font-black text-lg italic text-[#2563EB]">Visa</span>}
              {cardBrand === 'mastercard' && <span className="font-bold text-lg text-rose-500">Mastercard</span>}
              {cardBrand === 'amex' && <span className="font-bold text-lg text-sky-400">AMEX</span>}
              {cardBrand === 'generic' && <span className="text-xs border text-stone-300 px-2 py-0.5 rounded border-stone-600 font-mono">SECURE</span>}
            </div>

            <div className="my-2 z-10">
              <p className="font-mono text-base tracking-widest" id="display-card-number">
                {mockCardNum || "•••• •••• •••• ••••"}
              </p>
            </div>

            <div className="flex justify-between items-center z-10 text-xs text-stone-300 font-mono">
              <div>
                <p className="text-[9px] text-stone-400 uppercase font-sans">Expires</p>
                <p id="display-card-expiry">{mockExpiry || "MM/YY"}</p>
              </div>
              <div>
                <p className="text-[9px] text-stone-400 uppercase font-sans">Security</p>
                <p id="display-card-cvc">{mockCVC || "•••"}</p>
              </div>
            </div>
          </div>

          {/* Form Fields */}
          <div className="flex flex-col gap-4">
            {isMock ? (
              // Mock Fields rendering beautiful input elements
              <div className="flex flex-col gap-4">
                <div>
                  <label className="block text-xs font-black uppercase tracking-wider text-stone-500 mb-1.5">Card Number</label>
                  <div className="relative">
                    <input
                      type="text"
                      value={mockCardNum}
                      onChange={handleCardNumChange}
                      placeholder="4242 4242 4242 4242"
                      required
                      className="w-full px-4 py-3 bg-white border border-stone-200 rounded-xl focus:border-orange-500 focus:ring-1 focus:ring-orange-500 outline-none text-stone-800 font-medium placeholder-stone-300 transition-all font-mono"
                    />
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-300">
                      <svg className="w-6 h-6 stroke-current" fill="none" viewBox="0 0 24 24" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                      </svg>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-black uppercase tracking-wider text-stone-500 mb-1.5">Expires</label>
                    <input
                      type="text"
                      value={mockExpiry}
                      onChange={handleExpiryChange}
                      placeholder="MM/YY"
                      required
                      className="w-full px-4 py-3 bg-white border border-stone-200 rounded-xl focus:border-orange-500 focus:ring-1 focus:ring-orange-500 outline-none text-stone-800 font-medium placeholder-stone-300 transition-all font-mono text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-black uppercase tracking-wider text-stone-500 mb-1.5">CVC / CVV</label>
                    <input
                      type="password"
                      value={mockCVC}
                      onChange={handleCVCChange}
                      placeholder="123"
                      required
                      className="w-full px-4 py-3 bg-white border border-stone-200 rounded-xl focus:border-orange-500 focus:ring-1 focus:ring-orange-500 outline-none text-stone-800 font-medium placeholder-stone-300 transition-all font-mono text-center"
                    />
                  </div>
                </div>
              </div>
            ) : (
              // Real Stripe Fields (embedded using standard safe React wrapper)
              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-stone-500 mb-1.5">Debit or Credit Card Details</label>
                <div className="p-4 bg-white border border-stone-200 rounded-2xl outline-none hover:border-stone-300 focus-within:border-orange-500 focus-within:ring-1 focus-within:ring-orange-500 transition-all">
                  <CardElement
                    options={{
                      style: {
                        base: {
                          fontSize: '15px',
                          color: '#292524',
                          fontFamily: 'Inter, system-ui, sans-serif',
                          '::placeholder': {
                            color: '#d6d3d1',
                          },
                        },
                        invalid: {
                          color: '#dc2626',
                        },
                      },
                    }}
                  />
                </div>
              </div>
            )}

            {/* ZIP/Billing code field is shared for both models */}
            <div>
              <label className="block text-xs font-black uppercase tracking-wider text-stone-500 mb-1.5">Billing Postal / ZIP Code</label>
              <input
                type="text"
                value={mockZIP}
                onChange={handleZIPChange}
                placeholder="90210"
                required
                className="w-full px-4 py-3 bg-white border border-stone-200 rounded-xl focus:border-orange-500 focus:ring-1 focus:ring-orange-500 outline-none text-stone-800 font-medium placeholder-stone-300 transition-all font-mono uppercase"
              />
            </div>
          </div>

          {error && (
            <div className="text-xs bg-rose-50 text-rose-600 p-3.5 rounded-xl font-bold border border-rose-200 animate-in shake" id="stripe-error-banner">
              ⚠️ {error}
            </div>
          )}

          {/* Submit Button */}
          <button
            type="submit"
            disabled={isProcessing}
            className="w-full py-4 bg-orange-500 hover:bg-orange-600 active:bg-orange-700 text-white font-black text-xs uppercase tracking-widest rounded-2xl shadow-xl shadow-orange-500/10 flex items-center justify-center gap-2.5 transition-all hover:-translate-y-0.5 disabled:opacity-50 disabled:-translate-y-0 disabled:cursor-not-allowed"
            id="confirm-stripe-payment-btn"
          >
            {isProcessing ? (
              <>
                <svg className="animate-spin h-4 w-4 text-white" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                <span>Authorizing Stripe Card...</span>
              </>
            ) : (
              <>
                <svg className="w-4 h-4 fill-current" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clipRule="evenodd" />
                </svg>
                <span>Authorize & Pay ${amount.toFixed(2)}</span>
              </>
            )}
          </button>
        </>
      )}
    </form>
  );
};

// Outer Component that retrieves Stripe promise and Client Secrets and determines mode
export const StripePaymentModal: React.FC<StripePaymentModalProps> = ({
  amount,
  orderIds,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [stripePromise, setStripePromise] = useState<StripeJS | null | undefined>(undefined);
  const [clientSecret, setClientSecret] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [apiError, setApiError] = useState('');

  // 1. Initialise Stripe Promise and fetch Client Secret from backend
  useEffect(() => {
    if (!isOpen) return;

    const setupPayment = async () => {
      setIsLoading(true);
      setApiError('');
      
      try {
        // Prepare Stripe configuration promise
        const p = await getStripePromise();
        setStripePromise(p);

        // Fetch intent from secure backend proxy
        const res = await stripeService.createPaymentIntent(amount, orderIds);
        
        if (res.error) {
          setApiError(res.error);
        } else if (res.clientSecret) {
          setClientSecret(res.clientSecret);
        } else {
          setApiError("Backend returned invalid response.");
        }
      } catch (err: any) {
        setApiError(err.message || "Failed to initialize secure checkout session.");
      } finally {
        setIsLoading(false);
      }
    };

    setupPayment();
  }, [isOpen, amount, orderIds]);

  if (!isOpen) return null;

  const isMock = !stripePromise || !clientSecret || clientSecret.startsWith("mock_");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-sm animate-fade-in" id="stripe-checkout-modal">
      <div 
        className="w-full max-w-lg bg-white rounded-[2rem] shadow-2xl overflow-hidden border border-stone-100 flex flex-col justify-between max-h-[90vh] overflow-y-auto animate-in scale-in duration-300"
        id="stripe-modal-container"
      >
        {isLoading ? (
          <div className="p-16 flex flex-col items-center justify-center text-center gap-4">
            <svg className="animate-spin h-10 w-10 text-orange-500" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg>
            <p className="font-black text-stone-800 uppercase tracking-widest text-xs">Securing Stripe Session...</p>
          </div>
        ) : apiError ? (
          <div className="p-12 flex flex-col items-center justify-center text-center gap-4">
            <div className="w-12 h-12 bg-rose-100 text-rose-500 rounded-full flex items-center justify-center text-xl font-bold">⚠️</div>
            <h3 className="text-lg font-black text-stone-800">Checkout Unavailable</h3>
            <p className="text-xs text-stone-500 font-medium leading-relaxed mb-4">{apiError}</p>
            <button
              onClick={onClose}
              className="px-6 py-2.5 bg-stone-100 font-black rounded-xl text-stone-600 hover:bg-stone-200 text-xs uppercase tracking-widest"
            >
              Back to Portal
            </button>
          </div>
        ) : (
          /* Wrap in Stripe Elements if stripePromise is available (key is present) */
          isMock ? (
            // Wrap the mock form in Elements too, otherwise useStripe()/useElements()
            // inside CheckoutForm throw (react-stripe-js v6 requires an Elements context).
            <Elements stripe={stripePromise}>
              <CheckoutForm
                amount={amount}
                orderIds={orderIds}
                onSuccess={onSuccess}
                onClose={onClose}
                isMock={true}
                clientSecret={clientSecret}
              />
            </Elements>
          ) : (
            <Elements stripe={stripePromise} options={{ clientSecret }}>
              <CheckoutForm
                amount={amount}
                orderIds={orderIds}
                onSuccess={onSuccess}
                onClose={onClose}
                isMock={false}
                clientSecret={clientSecret}
              />
            </Elements>
          )
        )}
      </div>
    </div>
  );
};
