# WeatherKit API — v1.2.0

Base URL: https://api.weatherkit.example.com

## Authentication
Send your API key in the `X-Api-Key` header on every request.

## GET /v1/forecast
Query parameters:
- `city` (string, required): city name.

Response 200 JSON:
- `city` (string)
- `temp_c` (float): current temperature in Celsius.
- `humidity` (int): relative humidity percent.

Example:
{"city": "Jakarta", "temp_c": 31.5, "humidity": 74}
