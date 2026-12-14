FROM docker.io/library/eclipse-mosquitto:2.0
USER root
RUN apk add --no-cache python3 openssl
COPY bootstrap.py generate_certs.sh revoker.py /app/
ENTRYPOINT ["python3","/app/revoker.py"]
