# The agent's image (harness/Dockerfile, built as cad-env) with this task's mesh.
FROM cad-env
COPY reference.obj.gz /tmp/
RUN gunzip -c /tmp/reference.obj.gz > /app/reference.obj && rm /tmp/reference.obj.gz
