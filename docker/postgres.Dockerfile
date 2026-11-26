FROM postgres:16.16-alpine

# Use Alpine's privilege dropper in place of the bundled gosu build.
RUN apk add --no-cache --upgrade libxml2 su-exec \
    && rm /usr/local/bin/gosu /usr/local/bin/su-exec
RUN ln -s /sbin/su-exec /usr/local/bin/gosu
