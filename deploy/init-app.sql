\getenv app_password APP_DB_PASSWORD
CREATE ROLE krikbuzz_app LOGIN PASSWORD :'app_password';
GRANT CONNECT ON DATABASE krikbuzz TO krikbuzz_app;
GRANT USAGE, CREATE ON SCHEMA public TO krikbuzz_app;
