CREATE OR REPLACE FUNCTION voxa_notify_session_revocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM pg_notify('voxa_socket_revocations', json_build_object('userId', OLD.user_id, 'deviceId', OLD.device_id)::text);
  ELSIF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
    PERFORM pg_notify('voxa_socket_revocations', json_build_object('userId', NEW.user_id, 'deviceId', NEW.device_id)::text);
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION voxa_notify_account_revocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM pg_notify('voxa_socket_revocations', json_build_object('userId', OLD.id)::text);
  ELSIF OLD.account_status = 'active' AND NEW.account_status <> 'active' THEN
    PERFORM pg_notify('voxa_socket_revocations', json_build_object('userId', NEW.id)::text);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER voxa_session_revocation_notice
AFTER UPDATE OF revoked_at OR DELETE ON auth_sessions
FOR EACH ROW EXECUTE FUNCTION voxa_notify_session_revocation();

CREATE TRIGGER voxa_account_revocation_notice
AFTER UPDATE OF account_status OR DELETE ON users
FOR EACH ROW EXECUTE FUNCTION voxa_notify_account_revocation();
