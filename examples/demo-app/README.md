# Demo app

A small order desk for trying Kensho without your own product. Start it with `node server.js`, then open http://localhost:3100. Sign in as `manager@example.com` or `clerk@example.com`, password `demo`.

When `/kensho:analyze DEMO-1` asks for the ticket, paste this:

> **DEMO-1: Managers can cancel an order before it ships**
>
> As a manager I want to cancel an order from the Orders screen, so that we do not send something the customer no longer wants.
>
> - A manager can cancel a paid order. The screen says "Order cancelled" and the order shows as cancelled.
> - An order that has shipped or been delivered cannot be cancelled. The screen says "This order has already shipped" and the order does not change.
> - A clerk does not see the Cancel button, and the API refuses a clerk.
>
> Comment by the product owner: cancelling an order twice must also be refused, with "This order is already cancelled".

The app breaks one of these rules on purpose. A good run ends with a red test and a clear bug report, not a green run.
