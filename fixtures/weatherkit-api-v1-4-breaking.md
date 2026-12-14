# WeatherKit API — v1.4.0

Base URL: https://api.weatherkit.example.com

## Authentication
Send a Bearer token in the `Authorization: Bearer <token>` header.
The old `X-Api-Key` header is no longer accepted.

## GET /v1/forecast
Query parameters:
- `city` (string, required): city name.
- `units` (string, required): "metric" or "imperial".

Response 200 JSON:
- `city` (string)
- `temperature` (float): current temperature. Note: `temp_c` was renamed
  to `temperature` in 1.4.0 and `humidity` was removed.

Example:
{"city": "Jakarta", "temperature": 31.5}
