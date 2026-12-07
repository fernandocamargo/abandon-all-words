# Choose the refund for a cancelled order

## Business rule

- A customer can cancel a packed order before shipment.
- A cancellation refunds captured payment.
- A pending authorization is different from a captured payment.
- The order history shows who cancelled.
- A shipped order goes to the returns workflow.

## Resolution matrix

| Case           | Order status | Payment status | Customer action | Expected outcome            |
| -------------- | ------------ | -------------- | --------------- | --------------------------- |
| Paid order     | Packed       | Captured       | Cancel order    | Refund the captured payment |
| Shipped order  | Shipped      | Captured       | Request return  | Open the returns workflow   |
| No payment yet | Packed       | Authorized     | Cancel order    | Release the authorization   |
