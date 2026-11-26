ARG BASE_IMAGE=libretranslate/libretranslate:v1.10.0
FROM ${BASE_IMAGE}

ARG RUNTIME_USER=libretranslate
USER root
RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \
    && rm -rf /var/lib/apt/lists/*
# The CUDA image serves requests through Waitress. Reinstall the bundled app with its exact dependency updated.
RUN sed -i 's/"waitress ==2.1.2"/"waitress ==3.0.2"/' /app/pyproject.toml \
    && grep -Fq '"waitress ==3.0.2"' /app/pyproject.toml \
    && /app/venv/bin/python -m pip install --no-cache-dir --no-deps waitress==3.0.2 /app

USER ${RUNTIME_USER}
