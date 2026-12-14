# WeatherKit API — v1.3.0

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
- `wind_kph` (float, new in 1.3.0): wind speed in km/h. Optional field,
  existing fields are unchanged.

Example:
{"city": "Jakarta", "temp_c": 31.5, "humidity": 74, "wind_kph": 12.0}

## GET /v1/alerts (new in 1.3.0)
Returns active weather alerts for a city. This is an additional endpoint;
all v1.2.0 endpoints keep working exactly as before.
