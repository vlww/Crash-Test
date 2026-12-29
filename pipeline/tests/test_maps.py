from ct import config, geo


def test_supported_maps_have_a_and_b_site_callouts():
    assert config.MAPS == ("haven", "lotus", "pearl", "split", "ascent")

    for mapname in config.MAPS:
        sites = {
            callout["super"]
            for callout in geo.CALLOUTS[mapname]["callouts"]
            if callout["region"] == "Site"
        }
        assert {"A", "B"} <= sites
