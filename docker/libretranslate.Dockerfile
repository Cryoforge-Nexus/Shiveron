# syntax=docker/dockerfile:1
ARG BASE_IMAGE=ubuntu:24.04
FROM ${BASE_IMAGE} AS base

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
    && apt-get upgrade -y \
    && apt-get install -y --no-install-recommends bash ca-certificates libgomp1 python3 \
    && rm -rf /var/lib/apt/lists/*

FROM base AS builder
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3-venv \
    && rm -rf /var/lib/apt/lists/*

# The CUDA variant uses the GPU wheel in MiniSBD. ONNX Runtime 1.26 is the last PyPI minor targeting CUDA 12 by default.
ARG ONNX_GPU=false
ADD --checksum=sha256:d1352b1a764c68aac28bcb0a27720431a678338b0054f1337d7a5244803c3988 https://codeload.github.com/LibreTranslate/LibreTranslate/tar.gz/refs/tags/v1.10.0 /tmp/libretranslate.tar.gz
ADD --checksum=sha256:b40d0a32ad0b3aeb8477e06a9e4723b7fa34a30121731f6a5063d39b7b3a464e https://files.pythonhosted.org/packages/8a/09/648d539139188925d3c58272ccae9d8b0d51513a384e422ec1d4e4501ed1/minisbd-0.9.5.tar.gz /tmp/minisbd.tar.gz
WORKDIR /app
RUN --mount=type=cache,target=/root/.cache/pip tar -xzf /tmp/libretranslate.tar.gz -C /app --strip-components=1 \
    && sed -i -e 's/"waitress ==2.1.2"/"waitress ==3.0.2"/' \
       -e 's/"Flask ==2.2.5"/"Flask ==3.1.3"/' \
       -e 's/"Werkzeug ==2.3.8"/"Werkzeug ==3.1.9"/' \
       -e 's/"itsdangerous ==2.1.2"/"itsdangerous ==2.2.0"/' \
       -e 's/"Flask-Babel ==3.1.0"/"Flask-Babel ==4.0.0"/' \
       -e 's/"requests ==2.31.0"/"requests ==2.34.2"/' pyproject.toml \
    && python3 -m venv venv \
    && venv/bin/pip install --upgrade pip setuptools==84.2.1 \
    && venv/bin/pip install Babel==2.18.0 gunicorn==27.0.1 \
    && venv/bin/python scripts/compile_locales.py \
    && if [ "$ONNX_GPU" = true ]; then \
        mkdir /tmp/minisbd \
        && tar -xzf /tmp/minisbd.tar.gz -C /tmp/minisbd --strip-components=1 \
        && sed -i 's/"onnxruntime>=1.10.0"/"onnxruntime-gpu==1.26.0"/' /tmp/minisbd/pyproject.toml \
        && grep -Fq '"onnxruntime-gpu==1.26.0"' /tmp/minisbd/pyproject.toml \
        && venv/bin/pip install . /tmp/minisbd PyMuPDF==1.27.2.3; \
    else venv/bin/pip install .; fi \
    && venv/bin/pip check \
    && venv/bin/python -m pip uninstall -y pip

FROM base AS runtime
WORKDIR /app
ENV HOME=/home/libretranslate PATH=/app/venv/bin:$PATH
RUN groupadd --gid 1032 libretranslate \
    && useradd --uid 1032 --gid 1032 --home-dir /home/libretranslate --create-home libretranslate \
    && install -d -o 1032 -g 1032 /home/libretranslate/.local
COPY --from=builder --chown=1032:1032 /app /app
USER libretranslate
EXPOSE 5000

FROM runtime AS cuda
ENTRYPOINT ["libretranslate", "--host", "*"]

FROM runtime AS cpu
ENTRYPOINT ["./scripts/entrypoint.sh"]
