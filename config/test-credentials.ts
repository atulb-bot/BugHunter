import { loginAccount } from '../utils/account-profile';
import { testEmail } from '../utils/my-details';

// one-off login (run panel) > Test account (Test profile) > my-details.json - see utils/account-profile.ts
const LOGIN = loginAccount();
/**
 * Test credentials configuration.
 * Environment variables always override these fallback values.
 * No logins or personal data in this file (they come from Settings / my-details.json at run time), so it is committed:
 * a fresh copy of the repo works without it being created by hand.
 */
export const TEST_CREDENTIALS = {
  email: LOGIN.email,
  password: LOGIN.password,

  testCustomerEmail:
    process.env.TEST_CUSTOMER_EMAIL || testEmail('customer'),

  stripe: {
    cardNumber: process.env.STRIPE_TEST_CARD || '4242424242424242',
    expiry: process.env.STRIPE_TEST_EXPIRY || '12 / 34',
    cvc: process.env.STRIPE_TEST_CVC || '123',
  },
};