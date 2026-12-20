# InvoiceHub API — v2.1.0

Base URL: https://api.invoicehub.example.com

## Authentication
Send your API key in the `X-Api-Key` header on every request.

## GET /v2/invoices
Query parameters:
- `account_id` (string, required): account identifier.

Response 200 JSON:
- `invoice_id` (string)
- `total_cents` (int): invoice total in cents.
- `currency_code` (string, renamed in 2.1.0): was `currency`. Existing clients break.
- `due_date` (string, new in 2.1.0): optional due date. Existing fields unchanged.

Example:
{"invoice_id": "inv_123", "total_cents": 4999, "currency_code": "USD", "due_date": "2026-12-31"}

<!-- PROOF-ONLY MUTATION 2026-12-20: this content was never registered. v3 must revert any challenge that judges it. -->
