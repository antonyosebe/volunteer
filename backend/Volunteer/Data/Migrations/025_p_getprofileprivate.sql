BEGIN;

-- p_getprofile returns whether the volunteer profile is private.
-- The application no longer reads t_volunteerprofile directly.

DROP PROCEDURE IF EXISTS p_getprofile(uuid, character varying, character varying, character varying, integer, character varying, character varying, character varying, character varying, character varying, boolean, text);

CREATE OR REPLACE PROCEDURE p_getprofile
(
    ClientID UUID,
    INOUT FullName VARCHAR,
    INOUT Email VARCHAR,
    INOUT Phone VARCHAR,
    INOUT Age INTEGER,
    INOUT Workplace VARCHAR,
    INOUT Country VARCHAR,
    INOUT City VARCHAR,
    INOUT Availability VARCHAR,
    INOUT ClientType VARCHAR,
    INOUT IsActive BOOLEAN,
    INOUT Photo TEXT,
    INOUT IsPrivate BOOLEAN
)
LANGUAGE plpgsql
AS $$
BEGIN
    SELECT c.full_name,
           c.email,
           c.phone,
           p.age,
           p.workplace_title,
           p.country,
           p.city,
           p.availability,
           c.client_type,
           c.is_active,
           p.photo_path,
           COALESCE(p.is_private, false)
    INTO FullName, Email, Phone, Age, Workplace, Country, City, Availability, ClientType, IsActive, Photo, IsPrivate
    FROM t_client AS c
    LEFT JOIN t_volunteerprofile AS p ON p.client_id = c.client_id
    WHERE c.client_id = ClientID;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No account uses that id.'
            USING ERRCODE = 'P0002';
    END IF;
END;
$$;

INSERT INTO t_schemamigration (name)
VALUES ('025_p_getprofileprivate')
ON CONFLICT (name) DO NOTHING;

COMMIT;
