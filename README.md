# CityAir Run Planner

A cloud-hosted web application mashup for ICT905 Cloud Computing (Assessment 1). Users enter a place and date; the app geocodes the location, retrieves weather and air-quality data from independent public APIs, and returns a Good, Caution or Avoid verdict for outdoor running, shown with a map.

- **Live URL:** https://cityair-run-planner.vercel.app
- **Hosting:** Vercel (serverless functions)
- **Tests:** run `node --test test/plan.test.js`
- **Secrets:** no API keys are stored in this repository
