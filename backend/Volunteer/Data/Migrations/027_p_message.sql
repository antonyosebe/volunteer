BEGIN;

-- Direct messages between two accounts. Platform staff are not clients, so they stay out of this.

CREATE TABLE IF NOT EXISTS t_directmessage (
    message_id uuid PRIMARY KEY,
    sender_id uuid NOT NULL REFERENCES t_client (client_id) ON DELETE CASCADE,
    recipient_id uuid NOT NULL REFERENCES t_client (client_id) ON DELETE CASCADE,
    body varchar(1000) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    read_at timestamptz
);

CREATE INDEX IF NOT EXISTS ix_directmessage_sender ON t_directmessage (sender_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_directmessage_recipient ON t_directmessage (recipient_id, created_at DESC);

CREATE OR REPLACE FUNCTION p_sendmessage(SenderID uuid, RecipientID uuid, Body text)
RETURNS uuid
LANGUAGE plpgsql
AS $$
DECLARE
    v_sender uuid := SenderID;
    v_recipient uuid := RecipientID;
    v_body varchar(1000);
    v_sender_type varchar(32);
    v_recipient_type varchar(32);
    v_message uuid;
BEGIN
    v_body := NULLIF(btrim(Body), '');
    IF v_body IS NULL THEN
        RAISE EXCEPTION 'Write a message.'
            USING ERRCODE = '22023';
    END IF;

    IF char_length(v_body) > 1000 THEN
        RAISE EXCEPTION 'Keep a message under 1000 characters.'
            USING ERRCODE = '22023';
    END IF;

    IF v_sender = v_recipient THEN
        RAISE EXCEPTION 'Choose someone else to message.'
            USING ERRCODE = '22023';
    END IF;

    SELECT client.client_type
    INTO v_sender_type
    FROM t_client AS client
    WHERE client.client_id = v_sender
      AND client.is_active = true;

    IF NOT FOUND OR v_sender_type NOT IN ('volunteer', 'org_admin', 'org_member') THEN
        RAISE EXCEPTION 'No account uses that id.'
            USING ERRCODE = 'P0002';
    END IF;

    SELECT client.client_type
    INTO v_recipient_type
    FROM t_client AS client
    WHERE client.client_id = v_recipient
      AND client.is_active = true;

    IF NOT FOUND OR v_recipient_type NOT IN ('volunteer', 'org_admin', 'org_member') THEN
        RAISE EXCEPTION 'That person is not available for messages.'
            USING ERRCODE = 'P0002';
    END IF;

    v_message := gen_random_uuid();
    INSERT INTO t_directmessage (message_id, sender_id, recipient_id, body)
    VALUES (v_message, v_sender, v_recipient, v_body);

    RETURN v_message;
END;
$$;

CREATE OR REPLACE FUNCTION p_listmessageinbox(ClientID uuid)
RETURNS TABLE (
    other_id uuid,
    full_name varchar,
    photo_path text,
    client_type varchar,
    body varchar,
    created_at timestamptz,
    unread integer
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_client uuid := ClientID;
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM t_client AS client
        WHERE client.client_id = v_client
          AND client.is_active = true
    ) THEN
        RAISE EXCEPTION 'No account uses that id.'
            USING ERRCODE = 'P0002';
    END IF;

    RETURN QUERY
    WITH thread AS (
        SELECT CASE
                   WHEN message.sender_id = v_client THEN message.recipient_id
                   ELSE message.sender_id
               END AS other_id,
               message.body,
               message.created_at,
               CASE
                   WHEN message.recipient_id = v_client AND message.read_at IS NULL THEN 1
                   ELSE 0
               END AS is_unread
        FROM t_directmessage AS message
        WHERE message.sender_id = v_client
           OR message.recipient_id = v_client
    ),
    latest AS (
        SELECT DISTINCT ON (thread.other_id)
               thread.other_id,
               thread.body,
               thread.created_at
        FROM thread
        ORDER BY thread.other_id, thread.created_at DESC
    ),
    counts AS (
        SELECT thread.other_id, SUM(thread.is_unread)::integer AS unread_count
        FROM thread
        GROUP BY thread.other_id
    )
    SELECT latest.other_id,
           client.full_name,
           CASE
               WHEN COALESCE(profile.is_private, false) THEN NULL
               ELSE profile.photo_path
           END,
           client.client_type,
           latest.body,
           latest.created_at,
           counts.unread_count
    FROM latest
    JOIN counts ON counts.other_id = latest.other_id
    JOIN t_client AS client ON client.client_id = latest.other_id
    LEFT JOIN t_volunteerprofile AS profile ON profile.client_id = client.client_id
    ORDER BY latest.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION p_listmessagethread(ClientID uuid, OtherID uuid)
RETURNS TABLE (
    message_id uuid,
    sender_id uuid,
    body varchar,
    created_at timestamptz,
    mine boolean
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_client uuid := ClientID;
    v_other uuid := OtherID;
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM t_client AS client
        WHERE client.client_id = v_client
          AND client.is_active = true
    ) OR NOT EXISTS (
        SELECT 1
        FROM t_client AS other
        WHERE other.client_id = v_other
          AND other.is_active = true
          AND other.client_type IN ('volunteer', 'org_admin', 'org_member')
    ) THEN
        RAISE EXCEPTION 'No account uses that id.'
            USING ERRCODE = 'P0002';
    END IF;

    UPDATE t_directmessage AS message
    SET read_at = clock_timestamp()
    WHERE message.recipient_id = v_client
      AND message.sender_id = v_other
      AND message.read_at IS NULL;

    RETURN QUERY
    SELECT message.message_id,
           message.sender_id,
           message.body,
           message.created_at,
           message.sender_id = v_client
    FROM t_directmessage AS message
    WHERE (message.sender_id = v_client AND message.recipient_id = v_other)
       OR (message.sender_id = v_other AND message.recipient_id = v_client)
    ORDER BY message.created_at;
END;
$$;

INSERT INTO t_schemamigration (name)
VALUES ('027_p_message')
ON CONFLICT (name) DO NOTHING;

COMMIT;
