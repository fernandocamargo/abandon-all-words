# Retry a cancellation without refunding twice

> **Design example.** The store and order are fictional. Abandon All Words can parse this file
> today. Running it as a browser test is the target experience.

## Starting point

- Order 8042 is packed and has no tracking number.
- The customer paid €28 using two methods. Use the [original payment](#original-payment).
- There are four notebooks available to buy and one reserved for this order.
- The gift box in this order is personalized and cannot be sold to another customer.
- In this test, the payment provider records the first refund request, but its reply never reaches
  the store. A request for a new refund would create another payment.

## Cancel the order

- Open order 8042 and choose Cancel order.
- Fill in the [cancellation details](#cancellation-details).
- On the “Notebook” row:
  - Choose Return to stock.
- On the “Gift box” row:
  - Choose Keep out of stock.
- Confirm the cancellation.
- Wait until order history shows “Refund status unknown.” The order must still be visible there.
- Retry the cancellation from order history.
- Wait until order history shows “Refund completed,” then reload the page.

## Expected outcome

- Order 8042 is cancelled and no longer appears in the shipping queue.
- The payment provider's records show exactly one completed refund per payment method, for the
  amounts in the [original payment](#original-payment).
- There are five notebooks available to buy. The personalized gift box is still unavailable.
- The customer has exactly one cancellation email.

## Original payment

| Payment method | Amount |
| -------------- | ------ |
| Gift card      | €8     |
| Debit card     | €20    |

## Cancellation details

| Field  | Value           |
| ------ | --------------- |
| Reason | Changed my mind |
| Notify | Email           |
