BEGIN;

-- A message list shows a volunteer's photo, or an organisation's logo.
-- When neither exists, the apps fall back to the name initials.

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
               CASE
                   WHEN btrim(message.body) = '' THEN 'Attachment'::varchar
                   ELSE message.body
               END AS body,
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
               WHEN client.client_type = 'volunteer' AND COALESCE(profile.is_private, false) THEN NULL
               WHEN client.client_type = 'volunteer' THEN profile.photo_path
               ELSE (
                   SELECT organisation.logo_path
                   FROM t_organisationmember AS member
                   JOIN t_organisation AS organisation ON organisation.organisation_id = member.organisation_id
                   WHERE member.client_id = client.client_id
                     AND NULLIF(btrim(organisation.logo_path), '') IS NOT NULL
                   ORDER BY organisation.name
                   LIMIT 1
               )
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

INSERT INTO t_schemamigration (name)
VALUES ('031_p_messagephoto')
ON CONFLICT (name) DO NOTHING;

COMMIT;
