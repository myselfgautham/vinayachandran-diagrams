# Vinayachandran Diagrams

Documentation and Diagram Generation API for the open-source Vinayachandran visual error triage system.

## Development

Install dependencies and start the Astro development server:

```bash
npm install
npm run dev
```

The local documentation site and API are available at `http://localhost:4321`. The diagram endpoint is `POST /api/v1/diagrams`.

## Validation

```bash
npm run build
npm run format:check
```

The production build requires an Astro server adapter because the Diagram Generation API renders responses on demand.
