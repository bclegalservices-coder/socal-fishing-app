"""SoCal landing fish-report aggregator.

Each landing is scraped from ITS OWN website (one isolated adapter per landing),
normalized into landing_reports, and served to the app's Landings tab. We do NOT
scrape a competitor's aggregator — every adapter reads the landing's own published
reports and links/books straight back to them, so we drive them business.

Entry point:  python -m reports.run            (scrape all, store, health-check)
              python -m reports.run --probe SLUG (test one landing, print parsed rows)
"""
