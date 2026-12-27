# Kitna Protein

A phone-first protein tracker for Indian food. Sign up, get suggested daily protein, calorie and water targets, log meals by raw weight from 300+ Indian foods (IFCT 2017 values), read packaged-food labels from a photo with AI, follow a home workout and track weight.

## Files
- `index.html`: the whole app. Everything a user enters stays in their own browser (localStorage).
- `api/label.js`: a Vercel serverless function that sends a label photo to Google Gemini and returns the nutrition values. The Gemini key stays on the server.

## Deploy on Vercel
1. Put both files in a GitHub repository, keeping `api/label.js` inside an `api` folder.
2. In Vercel: Add New, Project, import the repository, keep the default settings.
3. Add the environment variable `GEMINI_API_KEY` with a key from Google AI Studio.
4. Deploy. Optional: set `GEMINI_MODEL` to choose a specific Gemini model.

Built for the Outskill AI Orchestrator hackathon (Personal Health Manager).
