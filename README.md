# Aurora Proxy

A polished, self-hosted web proxy and search interface built with Node.js.

## Run locally

```bash
npm start
```

Open `http://localhost:3000`.

Set a custom port with `PORT=8080 npm start`.

## Safety

The server blocks localhost and private-network destinations, credentials in URLs, and private IPv4/IPv6 addresses resolved from hostnames.
