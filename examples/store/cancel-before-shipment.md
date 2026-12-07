# Cancel a paid order before shipment

## Starting point

- Set `FEATURE_ORDER_CANCELLATION` to enabled.
- The customer has paid for an order that is packed but unshipped.

## Steps

- Fill the [cancellation details](#cancellation-details)
- Review the [original payment](#original-payment)
- Check the [reserved items](#reserved-items)
- Click on "Cancellation options" menu
  - Click on "Refund to original payment" option
- On the "Notebook" row:
  - Select "Return to stock" on "Stock action" field
- On the "Gift box" row:
  - Select "Do not return" on "Stock action" field
- Confirm the cancellation.

## Cancellation details

| Name                | Value           |
| ------------------- | --------------- |
| Cancellation reason | Changed my mind |
| Notification        | Email           |

## Original payment

- The customer's card was charged 28 euros.

## Reserved items

- One notebook and one gift box are reserved for the order.

## Expected outcome

- Order history shows that the order was cancelled and 28 euros were refunded.
- The notebook becomes available to order again. The gift box stays unavailable.
