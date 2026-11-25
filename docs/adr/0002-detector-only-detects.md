# The detector only detects; the API owns events, alert rules and alerts

The Python detector reads the stream and posts events (type, times, confidence) to the Node API over HTTP. Storing events, applying alert rules (alert, log only, off, minimum gap), sending alerts and serving the web app all belong to the API. We rejected one Python program doing everything: it would be simpler at first, but it would put product logic in the ML code and remove a boundary that is easy to test (`POST /events`) and that keeps TypeScript in charge of the product.
