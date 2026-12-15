BEGIN;

-- Community search finds a user, an organisation, or a volunteer by name or place.
-- Private volunteers and platform staff stay out of search.
-- Pending, rejected, and suspended organisations stay out too.

CREATE OR REPLACE FUNCTION p_searchcommunity(ViewerID uuid, Query text)
RETURNS TABLE (
    kind varchar,
    person_id uuid,
    full_name varchar,
    detail varchar,
    photo_path text
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_viewer uuid := ViewerID;
    v_query text;
    v_pattern text;
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM t_client AS client
        WHERE client.client_id = v_viewer
          AND client.is_active = true
    ) THEN
        RAISE EXCEPTION 'No account uses that id.'
            USING ERRCODE = 'P0002';
    END IF;

    v_query := NULLIF(left(btrim(Query), 80), '');
    IF v_query IS NULL THEN
        v_pattern := '%';
    ELSE
        v_pattern := '%' || replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    END IF;

    RETURN QUERY
    SELECT found.kind, found.person_id, found.full_name, found.detail, found.photo_path
    FROM (
        SELECT matches.kind, matches.person_id, matches.full_name, matches.detail, matches.photo_path
        FROM (
            SELECT 'volunteer'::varchar AS kind,
                   client.client_id AS person_id,
                   client.full_name,
                   NULLIF(btrim(concat_ws(', ', profile.city, profile.country)), '')::varchar AS detail,
                   profile.photo_path
            FROM t_client AS client
            LEFT JOIN t_volunteerprofile AS profile ON profile.client_id = client.client_id
            WHERE client.client_type = 'volunteer'
              AND client.is_active = true
              AND COALESCE(profile.is_private, false) = false
              AND (
                  client.full_name ILIKE v_pattern ESCAPE '\'
                  OR COALESCE(profile.city, '') ILIKE v_pattern ESCAPE '\'
                  OR COALESCE(profile.country, '') ILIKE v_pattern ESCAPE '\'
                  OR COALESCE(profile.workplace_title, '') ILIKE v_pattern ESCAPE '\'
              )
            ORDER BY client.full_name
            LIMIT 50
        ) AS matches

        UNION ALL

        SELECT matches.kind, matches.person_id, matches.full_name, matches.detail, matches.photo_path
        FROM (
            SELECT 'organisation'::varchar AS kind,
                   organisation.organisation_id AS person_id,
                   organisation.name AS full_name,
                   NULLIF(btrim(concat_ws(', ', organisation.city, organisation.country)), '')::varchar AS detail,
                   organisation.logo_path AS photo_path
            FROM t_organisation AS organisation
            WHERE organisation.status = 'approved'
              AND (
                  organisation.name ILIKE v_pattern ESCAPE '\'
                  OR COALESCE(organisation.city, '') ILIKE v_pattern ESCAPE '\'
                  OR COALESCE(organisation.country, '') ILIKE v_pattern ESCAPE '\'
                  OR COALESCE(organisation.contact_name, '') ILIKE v_pattern ESCAPE '\'
              )
            ORDER BY organisation.name
            LIMIT 50
        ) AS matches

        UNION ALL

        SELECT matches.kind, matches.person_id, matches.full_name, matches.detail, matches.photo_path
        FROM (
            SELECT 'user'::varchar AS kind,
                   member.client_id AS person_id,
                   client.full_name,
                   organisation.name::varchar AS detail,
                   organisation.logo_path AS photo_path
            FROM t_organisationmember AS member
            JOIN t_client AS client ON client.client_id = member.client_id
            JOIN t_organisation AS organisation ON organisation.organisation_id = member.organisation_id
            WHERE client.client_type IN ('org_admin', 'org_member')
              AND client.is_active = true
              AND organisation.status = 'approved'
              AND client.full_name ILIKE v_pattern ESCAPE '\'
            ORDER BY client.full_name, organisation.name
            LIMIT 50
        ) AS matches
    ) AS found
    ORDER BY found.full_name, found.kind;
END;
$$;

INSERT INTO t_schemamigration (name)
VALUES ('026_p_searchcommunity')
ON CONFLICT (name) DO NOTHING;

COMMIT;
