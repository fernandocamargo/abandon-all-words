# syntax=docker/dockerfile:1

FROM node:24.2.0-bookworm-slim AS build

WORKDIR /workspace

RUN corepack enable && corepack prepare pnpm@10.12.1 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json tsconfig.json ./
COPY packages ./packages

RUN pnpm install --frozen-lockfile
RUN pnpm --filter @aaw/cli... build

FROM node:24.2.0-bookworm-slim

ENV PATH="/opt/aaw-python/bin:${PATH}" \
    AAW_ACE_COMMAND="/usr/local/bin/ace" \
    AAW_ERG_GRAMMAR="/opt/aaw-erg/erg-2018-x86-64-0.9.34.dat" \
    AAW_STANZA_MODEL_DIR="/opt/aaw-stanza-resources" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY packages/cli/tools/linguistics/requirements.txt /tmp/aaw-linguistics-requirements.txt

RUN apt-get update \
    && apt-get install -y --no-install-recommends bzip2 ca-certificates curl python3 python3-pip python3-venv \
    && rm -rf /var/lib/apt/lists/*

RUN mkdir -p /opt/aaw-erg \
    && curl -fsSL https://sweaglesw.org/linguistics/ace/download/ace-0.9.34-x86-64.tar.gz -o /tmp/ace-0.9.34-x86-64.tar.gz \
    && echo "ba37875ff112217c76e35da121879762c21a3d8562b795b5a1dd9e9529d5f64d  /tmp/ace-0.9.34-x86-64.tar.gz" | sha256sum -c - \
    && tar -xzf /tmp/ace-0.9.34-x86-64.tar.gz -C /opt \
    && ln -s /opt/ace-0.9.34/ace /usr/local/bin/ace \
    && curl -fsSL https://sweaglesw.org/linguistics/ace/download/erg-2018-x86-64-0.9.34.dat.bz2 -o /tmp/erg-2018-x86-64-0.9.34.dat.bz2 \
    && echo "e792efa6141a1b30d343708b3372d6b2847d97a37d1c85420ac9f32376a67a19  /tmp/erg-2018-x86-64-0.9.34.dat.bz2" | sha256sum -c - \
    && bunzip2 -c /tmp/erg-2018-x86-64-0.9.34.dat.bz2 > /opt/aaw-erg/erg-2018-x86-64-0.9.34.dat \
    && rm -f /tmp/ace-0.9.34-x86-64.tar.gz /tmp/erg-2018-x86-64-0.9.34.dat.bz2

RUN python3 -m venv /opt/aaw-python \
    && python -m pip install --no-cache-dir --upgrade pip==25.1.1 setuptools==80.9.0 wheel==0.45.1 \
    && python -m pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.7.1 \
    && python -m pip install --no-cache-dir -r /tmp/aaw-linguistics-requirements.txt \
    && python -c "import benepar, fastcoref, spacy, stanza; benepar.download('benepar_en3'); stanza.download('en', model_dir='/opt/aaw-stanza-resources', package='combined', processors='tokenize,mwt,pos,lemma,depparse', verbose=True); stanza.download('en', model_dir='/opt/aaw-stanza-resources', package=None, processors={'ner':'ontonotes-ww-multi_nocharlm'}, verbose=True); spacy.blank('en').add_pipe('benepar', config={'model': 'benepar_en3'}); spacy.load('en_core_web_sm'); print(stanza.__name__, fastcoref.__name__)"

COPY --from=build /workspace/package.json /workspace/pnpm-lock.yaml /workspace/pnpm-workspace.yaml ./
COPY --from=build /workspace/node_modules ./node_modules
COPY --from=build /workspace/packages ./packages

RUN chmod +x /app/packages/cli/dist/src/index.js \
    && ln -s /app/packages/cli/dist/src/index.js /usr/local/bin/prose-ast

ENTRYPOINT ["prose-ast"]
