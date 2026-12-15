BEGIN;

-- A volunteer can add an address, an organisation they want to help,
-- their professional expertise, and a short bio.

ALTER TABLE t_volunteerprofile
    ADD COLUMN IF NOT EXISTS address text,
    ADD COLUMN IF NOT EXISTS interested_organisation text,
    ADD COLUMN IF NOT EXISTS professional_expertise text,
    ADD COLUMN IF NOT EXISTS bio text;

DROP PROCEDURE IF EXISTS p_getprofile(uuid, character varying, character varying, character varying, integer, character varying, character varying, character varying, character varying, character varying, boolean, text, boolean);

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
    INOUT IsPrivate BOOLEAN,
    INOUT Address TEXT,
    INOUT InterestedOrganisation TEXT,
    INOUT ProfessionalExpertise TEXT,
    INOUT Bio TEXT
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
           COALESCE(p.is_private, false),
           p.address,
           p.interested_organisation,
           p.professional_expertise,
           p.bio
    INTO FullName, Email, Phone, Age, Workplace, Country, City, Availability, ClientType, IsActive, Photo, IsPrivate, Address, InterestedOrganisation, ProfessionalExpertise, Bio
    FROM t_client AS c
    LEFT JOIN t_volunteerprofile AS p ON p.client_id = c.client_id
    WHERE c.client_id = ClientID;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No account uses that id.'
            USING ERRCODE = 'P0002';
    END IF;
END;
$$;

DROP PROCEDURE IF EXISTS p_addeditprofile(uuid, character varying, character varying, integer, character varying, character varying, character varying, character varying);

CREATE OR REPLACE PROCEDURE p_addeditprofile
(
    ClientID UUID,
    FullName VARCHAR,
    Phone VARCHAR,
    Age INTEGER,
    Workplace VARCHAR,
    Country VARCHAR,
    City VARCHAR,
    Availability VARCHAR,
    Address TEXT,
    InterestedOrganisation TEXT,
    ProfessionalExpertise TEXT,
    Bio TEXT
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_name varchar(200);
    v_phone varchar(40);
    v_age integer;
    v_work varchar(200);
    v_country varchar(120);
    v_city varchar(120);
    v_availability varchar(200);
    v_address text;
    v_interest text;
    v_expertise text;
    v_bio text;
    v_type varchar(32);
BEGIN
    v_name := NULLIF(btrim(FullName), '');
    v_phone := NULLIF(btrim(Phone), '');
    v_age := Age;
    v_work := NULLIF(btrim(Workplace), '');
    v_country := NULLIF(btrim(Country), '');
    v_city := NULLIF(btrim(City), '');
    v_availability := NULLIF(btrim(Availability), '');
    v_address := NULLIF(btrim(Address), '');
    v_interest := NULLIF(btrim(InterestedOrganisation), '');
    v_expertise := NULLIF(btrim(ProfessionalExpertise), '');
    v_bio := NULLIF(btrim(Bio), '');

    IF v_name IS NULL THEN
        RAISE EXCEPTION 'Enter your full name.'
            USING ERRCODE = '22023';
    END IF;

    IF v_age IS NOT NULL AND (v_age < 1 OR v_age > 120) THEN
        RAISE EXCEPTION 'Enter an age from 1 to 120.'
            USING ERRCODE = '22023';
    END IF;

    IF v_address IS NOT NULL AND char_length(v_address) > 300 THEN
        RAISE EXCEPTION 'Enter an address of 300 characters or fewer.'
            USING ERRCODE = '22023';
    END IF;

    IF v_interest IS NOT NULL AND char_length(v_interest) > 200 THEN
        RAISE EXCEPTION 'Enter an interested organisation of 200 characters or fewer.'
            USING ERRCODE = '22023';
    END IF;

    IF v_expertise IS NOT NULL AND char_length(v_expertise) > 400 THEN
        RAISE EXCEPTION 'Enter professional expertise of 400 characters or fewer.'
            USING ERRCODE = '22023';
    END IF;

    IF v_bio IS NOT NULL AND char_length(v_bio) > 1000 THEN
        RAISE EXCEPTION 'Enter a bio of 1000 characters or fewer.'
            USING ERRCODE = '22023';
    END IF;

    UPDATE t_client AS client
    SET full_name = v_name,
        phone = v_phone,
        updated_at = clock_timestamp()
    WHERE client.client_id = ClientID
    RETURNING client.client_type INTO v_type;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No account uses that id.'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_type = 'volunteer' THEN
        INSERT INTO t_volunteerprofile (
            client_id, age, workplace_title, country, city, availability,
            address, interested_organisation, professional_expertise, bio)
        VALUES (
            ClientID, v_age, v_work, v_country, v_city, v_availability,
            v_address, v_interest, v_expertise, v_bio)
        ON CONFLICT (client_id) DO UPDATE
        SET age = EXCLUDED.age,
            workplace_title = EXCLUDED.workplace_title,
            country = EXCLUDED.country,
            city = EXCLUDED.city,
            availability = EXCLUDED.availability,
            address = EXCLUDED.address,
            interested_organisation = EXCLUDED.interested_organisation,
            professional_expertise = EXCLUDED.professional_expertise,
            bio = EXCLUDED.bio;
    END IF;
END;
$$;

INSERT INTO t_schemamigration (name)
VALUES ('029_p_profileabout')
ON CONFLICT (name) DO NOTHING;

COMMIT;
