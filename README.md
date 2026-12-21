
# Environmental Operations and Risk Platform

## Project Description

The Environmental Operations and Risk Platform is a web application designed to help outdoor operations teams monitor environmental conditions across three Maryland locations: College Park, Ocean City, and Westminster.

The application retrieves weather forecasts and air-quality data through Open-Meteo, evaluates environmental conditions against configurable risk thresholds, and allows users to create and manage mitigation tasks.

This application was developed for INST377 at the University of Maryland as an academic demonstration of full-stack web development.

## Target Browsers

The application targets the following desktop browsers:

- Google Chrome
- Microsoft Edge
- Mozilla Firefox
- Safari

The application also targets mobile Chrome on Android and Safari on iOS through responsive HTML and CSS formatting.

## External APIs and Data Sources

- Open-Meteo Weather Forecast API
- Open-Meteo Air Quality API
- Open-Meteo Geocoding API
- OpenStreetMap (map data)

## Technologies Used

- HTML5
- CSS
- Vanilla JavaScript
- Node.js
- Express.js
- Supabase PostgreSQL
- Supabase JavaScript SDK
- Native Fetch API
- Chart.js
- Leaflet
- Vercel

## Developer Manual

Additional technical documentation is available in the [Developer Manual](docs/DEVELOPER_MANUAL.md).

---

# Developer Manual

## System Architecture

The frontend uses HTML, CSS, and vanilla JavaScript. Browser requests are made through the native Fetch API to the Node.js and Express backend.

The backend retrieves external environmental data from Open-Meteo and communicates with the hosted Supabase PostgreSQL database using the Supabase JavaScript SDK.

Chart.js displays environmental trends, while Leaflet displays the monitored locations geographically.

## Installation

### Requirements

- Node.js 24
- npm
- Git
- A Supabase project

Clone the GitHub repository and navigate to the project directory.

Install all application dependencies:

```bash
npm ci
```

## Database Configuration

Create a Supabase project and configure the following tables through the Supabase Table Editor:

- monitored_sites
- environmental_risk_rules
- mitigation_tasks

The monitored_sites table stores location names, coordinates, and time zones.

The environmental_risk_rules table stores configurable environmental thresholds associated with individual monitored sites.

The mitigation_tasks table stores tasks and their completion statuses.

Both environmental_risk_rules and mitigation_tasks reference the primary key of monitored_sites through a site_id foreign key.

Detailed table definitions and configuration instructions are provided in docs/DEVELOPER_MANUAL.md.

## Environment Variables

Create a .env file in the project root containing the following variables:

```env
SUPABASE_URL=your_supabase_project_url
SUPABASE_SECRET_KEY=your_supabase_secret_key
```

Keep all actual database credentials private. The .env file must not be committed to GitHub.

## Running the Application

Start the Express server:

```bash
npm start
```

Open the application at:

http://localhost:3000

For development with automatic server restarting:

```bash
npm run dev
```

## Running Tests

Execute the existing automated tests:

```bash
node --test
```

The tests cover environmental risk calculations, input validation, and backend operations using mocked service responses.

Live integration testing requires valid Supabase credentials and internet connectivity.

## Backend API Endpoints

| Method | Endpoint | Description |

| GET | /api/health | Checks whether the Express server is responding. |
| GET | /api/locations | Searches geographic locations through Open-Meteo Geocoding. |
| GET | /api/environment | Retrieves weather and air-quality data for supplied coordinates. |
| GET | /api/sites | Retrieves monitored sites from Supabase. |
| GET | /api/sites/:siteId/risk | Calculates environmental risk for the selected site. |
| GET | /api/sites/:siteId/rules | Retrieves the configured risk thresholds for a site. |
| PATCH | /api/sites/:siteId/rules/:ruleId | Updates an existing environmental risk threshold. |
| GET | /api/sites/:siteId/tasks | Retrieves mitigation tasks associated with a site. |
| POST | /api/sites/:siteId/tasks | Creates a mitigation task in Supabase. |
| PATCH | /api/sites/:siteId/tasks/:taskId | Updates the status of an existing mitigation task. |

The siteId, ruleId, and taskId parameters represent UUID identifiers stored in Supabase.

The backend exchanges application data using HTTP requests and JSON responses.

## Deployment

The application is deployed through Vercel.

Import the GitHub repository into Vercel and configure SUPABASE_URL and SUPABASE_SECRET_KEY as server-side environment variables.

Deploy the project using the existing Express application and Vercel configuration.

## Known Limitations

- Environmental measurements depend on Open-Meteo availability.
- Forecast and air-quality model estimates may differ from actual site conditions.
- Demonstration risk thresholds are not authoritative safety recommendations.
- The application uses a shared database without individual user authentication.
- Internet connectivity is required for live environmental data, external map tiles, and hosted database operations.

## Future Development Roadmap

Potential future improvements include:

- Adding support for additional monitored locations.
- Providing more configurable environmental risk metrics.
- Improving mobile accessibility and usability.
- Implementing environmental alerts and notifications.
- Introducing individual user accounts for a production version.
- Expanding automated test coverage.

These features are outside the scope of the current academic demonstration.

## Author

Matt Lahr INST377
