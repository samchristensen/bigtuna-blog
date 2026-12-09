FROM golang:1.27.4-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 go test -mod=readonly ./... && CGO_ENABLED=0 go build -mod=readonly -trimpath -ldflags='-s -w' -o /llm-bridge .

FROM alpine:3.23
RUN apk add --no-cache ca-certificates
COPY --from=build /llm-bridge /usr/local/bin/llm-bridge
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/llm-bridge"]
