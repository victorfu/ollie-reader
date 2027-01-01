// Runs in the Microsoft sign-in window and hands the result back to the app.
import { broadcastResponseToMainFrame } from "@azure/msal-browser/redirect-bridge";

broadcastResponseToMainFrame().catch(() => window.close());
