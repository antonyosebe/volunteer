BEGIN;

-- An organisation admin can add an address, mission, vision, description,
-- a donation link or account, and a logo.

DROP PROCEDURE IF EXISTS p_getorganisation(uuid, uuid, character varying, character varying, character varying, character varying, character varying, character varying);

CREATE OR REPLACE PROCEDURE p_getorganisation
(
    ClientID UUID,
    INOUT OrganisationID UUID,
    INOUT Name VARCHAR,
    INOUT Email VARCHAR,
    INOUT Country VARCHAR,
    INOUT City VARCHAR,
    INOUT Status VARCHAR,
    INOUT MemberRole VARCHAR,
    INOUT Address TEXT,
    INOUT Mission TEXT,
    INOUT Vision TEXT,
    INOUT Description TEXT,
    INOUT LogoPath TEXT,
    INOUT DonationLabel VARCHAR,
    INOUT DonationValue TEXT
)
LANGUAGE plpgsql
AS $$
BEGIN
    SELECT organisation.organisation_id,
           organisation.name,
           organisation.email,
           organisation.country,
           organisation.city,
           organisation.status,
           member.member_role,
           organisation.address,
           organisation.mission,
           organisation.vision,
           organisation.description,
           organisation.logo_path,
           payment.label,
           payment.url_or_account
    INTO OrganisationID, Name, Email, Country, City, Status, MemberRole,
         Address, Mission, Vision, Description, LogoPath, DonationLabel, DonationValue
    FROM t_organisation AS organisation
    JOIN t_organisationmember AS member ON member.organisation_id = organisation.organisation_id
    LEFT JOIN LATERAL (
        SELECT link.label, link.url_or_account
        FROM t_organisationpaymentlink AS link
        WHERE link.organisation_id = organisation.organisation_id
        ORDER BY link.link_id
        LIMIT 1
    ) AS payment ON true
    WHERE member.client_id = ClientID;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No organisation uses that account.'
            USING ERRCODE = 'P0002';
    END IF;
END;
$$;

DROP PROCEDURE IF EXISTS p_editorganisation(uuid, character varying, character varying, character varying);

CREATE OR REPLACE PROCEDURE p_editorganisation
(
    ClientID UUID,
    Name VARCHAR,
    City VARCHAR,
    Country VARCHAR,
    Address TEXT,
    Mission TEXT,
    Vision TEXT,
    Description TEXT,
    DonationLabel VARCHAR,
    DonationValue TEXT
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_name varchar(200);
    v_city varchar(120);
    v_country varchar(120);
    v_address text;
    v_mission text;
    v_vision text;
    v_description text;
    v_label varchar(120);
    v_donation text;
    v_org uuid;
BEGIN
    v_name := NULLIF(btrim(Name), '');
    v_city := NULLIF(btrim(City), '');
    v_country := NULLIF(btrim(Country), '');
    v_address := NULLIF(btrim(Address), '');
    v_mission := NULLIF(btrim(Mission), '');
    v_vision := NULLIF(btrim(Vision), '');
    v_description := NULLIF(btrim(Description), '');
    v_label := NULLIF(btrim(DonationLabel), '');
    v_donation := NULLIF(btrim(DonationValue), '');

    IF ClientID IS NULL OR v_name IS NULL THEN
        RAISE EXCEPTION 'Enter the organisation name.'
            USING ERRCODE = '22023';
    END IF;

    IF char_length(v_name) > 200 THEN
        RAISE EXCEPTION 'Enter an organisation name of 200 characters or fewer.'
            USING ERRCODE = '22023';
    END IF;

    IF v_city IS NOT NULL AND char_length(v_city) > 120 THEN
        RAISE EXCEPTION 'Enter a city of 120 characters or fewer.'
            USING ERRCODE = '22023';
    END IF;

    IF v_country IS NOT NULL AND char_length(v_country) > 120 THEN
        RAISE EXCEPTION 'Enter a country of 120 characters or fewer.'
            USING ERRCODE = '22023';
    END IF;

    IF v_address IS NOT NULL AND char_length(v_address) > 400 THEN
        RAISE EXCEPTION 'Enter an address of 400 characters or fewer.'
            USING ERRCODE = '22023';
    END IF;

    IF v_mission IS NOT NULL AND char_length(v_mission) > 1000 THEN
        RAISE EXCEPTION 'Enter a mission of 1000 characters or fewer.'
            USING ERRCODE = '22023';
    END IF;

    IF v_vision IS NOT NULL AND char_length(v_vision) > 1000 THEN
        RAISE EXCEPTION 'Enter a vision of 1000 characters or fewer.'
            USING ERRCODE = '22023';
    END IF;

    IF v_description IS NOT NULL AND char_length(v_description) > 2000 THEN
        RAISE EXCEPTION 'Enter a description of 2000 characters or fewer.'
            USING ERRCODE = '22023';
    END IF;

    IF v_label IS NOT NULL AND v_donation IS NULL THEN
        RAISE EXCEPTION 'Enter a donation link or account.'
            USING ERRCODE = '22023';
    END IF;

    IF v_label IS NOT NULL AND char_length(v_label) > 120 THEN
        RAISE EXCEPTION 'Enter a donation description of 120 characters or fewer.'
            USING ERRCODE = '22023';
    END IF;

    IF v_donation IS NOT NULL AND char_length(v_donation) > 500 THEN
        RAISE EXCEPTION 'Enter a donation link or account of 500 characters or fewer.'
            USING ERRCODE = '22023';
    END IF;

    IF v_donation IS NOT NULL AND v_donation ~ '^[A-Za-z][A-Za-z0-9+.-]*://' AND v_donation !~* '^https?://' THEN
        RAISE EXCEPTION 'A donation link must start with http:// or https://.'
            USING ERRCODE = '22023';
    END IF;

    IF v_donation IS NOT NULL AND v_donation ~* '^https?://' AND v_donation ~ '\s' THEN
        RAISE EXCEPTION 'Enter a donation link without spaces.'
            USING ERRCODE = '22023';
    END IF;

    SELECT member.organisation_id
    INTO v_org
    FROM t_organisationmember AS member
    WHERE member.client_id = ClientID
      AND member.member_role = 'org_admin';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Only an organisation admin can edit this profile.'
            USING ERRCODE = '22023';
    END IF;

    UPDATE t_organisation AS organisation
    SET name = v_name,
        city = v_city,
        country = v_country,
        address = v_address,
        mission = v_mission,
        vision = v_vision,
        description = v_description,
        updated_at = clock_timestamp()
    WHERE organisation.organisation_id = v_org;

    UPDATE t_client AS client
    SET full_name = v_name,
        updated_at = clock_timestamp()
    WHERE client.client_id = ClientID;

    DELETE FROM t_organisationpaymentlink AS link
    WHERE link.organisation_id = v_org;

    IF v_donation IS NOT NULL THEN
        INSERT INTO t_organisationpaymentlink (link_id, organisation_id, provider, label, url_or_account)
        VALUES (
            gen_random_uuid(),
            v_org,
            CASE WHEN v_donation ~* '^https?://' THEN 'link' ELSE 'custom' END,
            v_label,
            v_donation
        );
    END IF;
END;
$$;

CREATE OR REPLACE PROCEDURE p_setorganisationlogo
(
    ClientID UUID,
    LogoPath TEXT
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_org uuid;
    v_path text;
BEGIN
    v_path := NULLIF(btrim(LogoPath), '');

    SELECT member.organisation_id
    INTO v_org
    FROM t_organisationmember AS member
    WHERE member.client_id = ClientID
      AND member.member_role = 'org_admin';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Only an organisation admin can edit this profile.'
            USING ERRCODE = '22023';
    END IF;

    UPDATE t_organisation AS organisation
    SET logo_path = v_path,
        updated_at = clock_timestamp()
    WHERE organisation.organisation_id = v_org;
END;
$$;

CREATE OR REPLACE FUNCTION p_listpublicorganisations()
RETURNS TABLE (
    organisation_id uuid,
    name varchar,
    city varchar,
    country varchar
)
LANGUAGE sql
AS $$
    SELECT organisation.organisation_id, organisation.name, organisation.city, organisation.country
    FROM t_organisation AS organisation
    WHERE organisation.status = 'approved'
    ORDER BY organisation.name;
$$;

CREATE OR REPLACE FUNCTION p_getpublicorganisation(OrganisationID UUID)
RETURNS TABLE (
    name varchar,
    country varchar,
    city varchar,
    address text,
    mission text,
    vision text,
    description text,
    logo_path text,
    donation_label varchar,
    donation_value text
)
LANGUAGE sql
AS $$
    SELECT organisation.name,
           organisation.country,
           organisation.city,
           organisation.address,
           organisation.mission,
           organisation.vision,
           organisation.description,
           organisation.logo_path,
           payment.label,
           payment.url_or_account
    FROM t_organisation AS organisation
    LEFT JOIN LATERAL (
        SELECT link.label, link.url_or_account
        FROM t_organisationpaymentlink AS link
        WHERE link.organisation_id = organisation.organisation_id
        ORDER BY link.link_id
        LIMIT 1
    ) AS payment ON true
    WHERE organisation.organisation_id = OrganisationID
      AND organisation.status = 'approved';
$$;

INSERT INTO t_schemamigration (name)
VALUES ('030_p_organisationprofile')
ON CONFLICT (name) DO NOTHING;

COMMIT;
