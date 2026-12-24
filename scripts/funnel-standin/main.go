// A stand-in for Tailscale Funnel, for scripts/away-check.mjs: a TLS server that passes requests on
// to the robots' door the way `tailscale funnel https+insecure://server:8098` does.
//
// Tailscale's own proxy (ipn/ipnlocal/serve.go) is Go's httputil.ReverseProxy with a Rewrite that
// keeps the Host, sets X-Forwarded-*, and marks what came in from the internet with
// "Tailscale-Funnel-Request: ?1" after removing any such header the caller sent. This does the
// same with the same library, so what the robot's firmware meets here (HTTP/1.0 requests, kept
// connections, an upgrade, answers without a length) is what it meets there. What it is not: the
// internet, Tailscale's relays, or a Let's Encrypt certificate.
package main

import (
	"crypto/tls"
	"flag"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
)

func main() {
	listen := flag.String("listen", "127.0.0.1:8443", "address to serve TLS on")
	target := flag.String("target", "https://127.0.0.1:8098", "the robots' door")
	cert := flag.String("cert", "", "certificate chain (PEM)")
	key := flag.String("key", "", "private key (PEM)")
	flag.Parse()
	to, err := url.Parse(*target)
	if err != nil {
		log.Fatal(err)
	}
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	transport.TLSClientConfig = &tls.Config{InsecureSkipVerify: true} // https+insecure://
	proxy := &httputil.ReverseProxy{
		Transport: transport,
		Rewrite: func(r *httputil.ProxyRequest) {
			r.SetURL(to)
			r.Out.Host = r.In.Host
			r.Out.Header.Set("X-Forwarded-Host", r.In.Host)
			r.Out.Header.Set("X-Forwarded-Proto", "https")
			r.Out.Header.Set("X-Forwarded-For", "203.0.113.7")
			for name := range r.Out.Header {
				if http.CanonicalHeaderKey(name) == "Tailscale-Funnel-Request" {
					delete(r.Out.Header, name)
				}
			}
			r.Out.Header.Set("Tailscale-Funnel-Request", "?1")
		},
	}
	server := &http.Server{Addr: *listen, Handler: proxy}
	log.Printf("funnel stand-in: https://%s -> %s", *listen, *target)
	log.Fatal(server.ListenAndServeTLS(*cert, *key))
}
