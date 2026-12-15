# InvoiceHub API — v2.2.0

Base URL: https://api.invoicehub.example.com

## Authentication
OAuth2 bearer tokens are now required. API keys in the `X-Api-Key` header are no longer accepted.

## GET /v2/invoices
Query parameters:
- `account_id` (string, required): account identifier.
- `region` (string, required, new in 2.2.0): billing region. Requests without it are rejected.

Response 200 JSON:
- `invoice_id` (string)
- `amount_minor` (int): renamed from `total_cents`, which was removed.
- `currency` (string)

Example:
{"invoice_id": "inv_123", "amount_minor": 4999, "currency": "USD"}
