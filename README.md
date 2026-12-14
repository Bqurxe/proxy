# Aurora Proxy

A polished, self-hosted web proxy and search interface built with Node.js.

## Run locally

```bash
npm start
```

Open `http://localhost:3000`.

Set a custom port with `PORT=8080 npm start`.

## Deploy to Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Bqurxe/proxy)

## Safety

The server blocks localhost and private-network destinations, credentials in URLs, and private IPv4/IPv6 addresses resolved from hostnames.
